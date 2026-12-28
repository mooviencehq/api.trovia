/**
 * Seeds every Nigerian state, LGA, ward and community (INEC polling units) from
 * scripts/data/nigeria-locations.json.gz. See scripts/data/build-nigeria-locations.py for the sources.
 *
 *   pnpm seed:locations
 *
 * Safe to run again: anything already present (matched by INEC code, or by name within its parent)
 * is left alone and only missing rows are added. Reads DATABASE_URL from .env.
 */
import 'dotenv/config';
import { readFileSync } from 'fs';
import { join } from 'path';
import { gunzipSync } from 'zlib';
import { DataSource, In, Repository } from 'typeorm';
import * as entityModule from '../src/entities';
import { Community, Lga, State, Ward } from '../src/entities/location.entity';

type UnitRow = [name: string, code: string];
type WardRow = { n: string; c: string; lat: number | null; lng: number | null; u: UnitRow[] };
type LgaRow = { n: string; c: string; w: WardRow[] };
type StateRow = { n: string; c: string; l: LgaRow[] };

const BATCH = 2000;
const key = (parentId: string, value: string) => `${parentId}|${value.trim().toLowerCase()}`;

/** Inserts rows in batches and returns their new ids in the same order. */
async function insertAll<T extends { id: string }>(repo: Repository<T>, rows: Partial<T>[]) {
  const ids: string[] = [];
  for (let i = 0; i < rows.length; i += BATCH) {
    const result = await repo
      .createQueryBuilder()
      .insert()
      .values(rows.slice(i, i + BATCH) as any)
      .returning(['id'])
      .execute();
    ids.push(...result.identifiers.map((r) => r.id as string));
  }
  return ids;
}

async function main() {
  const file = join(__dirname, 'data', 'nigeria-locations.json.gz');
  const data = JSON.parse(gunzipSync(readFileSync(file)).toString('utf8')) as StateRow[];

  const db = new DataSource({
    type: 'postgres',
    url: process.env.DATABASE_URL,
    entities: Object.values(entityModule).filter((v) => typeof v === 'function') as Function[],
    synchronize: true,
  });
  await db.initialize();
  const states = db.getRepository(State);
  const lgas = db.getRepository(Lga);
  const wards = db.getRepository(Ward);
  const communities = db.getRepository(Community);
  if ((await states.count()) >= 36) {
    console.log('Locations already seeded; skipping.');
    await db.destroy();
    return;
  }
  const added = { states: 0, lgas: 0, wards: 0, communities: 0 };

  try {
    for (const s of data) {
      let state =
        (await states.findOne({ where: { name: s.n } })) ?? (await states.findOne({ where: { code: s.c } }));
      if (!state) {
        state = await states.save(states.create({ name: s.n, code: s.c }));
        added.states++;
      }

      // LGAs
      const existingLgas = await lgas.find({ where: { stateId: state.id } });
      const lgaIds = new Map<string, string>();
      for (const l of existingLgas) {
        if (l.code) lgaIds.set(`code:${l.code}`, l.id);
        lgaIds.set(key(state.id, l.name), l.id);
      }
      const lgaFor = (l: LgaRow) => lgaIds.get(`code:${l.c}`) ?? lgaIds.get(key(state!.id, l.n));
      const newLgas = s.l.filter((l) => !lgaFor(l));
      const newLgaIds = await insertAll(lgas, newLgas.map((l) => ({ name: l.n, code: l.c, stateId: state!.id })));
      newLgas.forEach((l, i) => lgaIds.set(`code:${l.c}`, newLgaIds[i]));
      added.lgas += newLgas.length;

      // Wards
      const lgaIdList = s.l.map((l) => lgaFor(l)!);
      const existingWards = await wards.find({ where: { lgaId: In(lgaIdList) } });
      const wardIds = new Map<string, string>();
      for (const w of existingWards) {
        if (w.code) wardIds.set(`code:${w.code}`, w.id);
        wardIds.set(key(w.lgaId, w.name), w.id);
      }
      const wardFor = (w: WardRow, lgaId: string) => wardIds.get(`code:${w.c}`) ?? wardIds.get(key(lgaId, w.n));
      const newWards: { row: WardRow; lgaId: string }[] = [];
      s.l.forEach((l) => l.w.forEach((w) => !wardFor(w, lgaFor(l)!) && newWards.push({ row: w, lgaId: lgaFor(l)! })));
      const newWardIds = await insertAll(
        wards,
        newWards.map(({ row, lgaId }) => ({ name: row.n, code: row.c, lgaId })),
      );
      newWards.forEach(({ row }, i) => wardIds.set(`code:${row.c}`, newWardIds[i]));
      added.wards += newWards.length;

      // Communities (polling units), with the ward's centre as an approximate coordinate.
      const wardIdList = s.l.flatMap((l) => l.w.map((w) => wardFor(w, lgaFor(l)!)!));
      const existingCodes = new Set<string>();
      for (let i = 0; i < wardIdList.length; i += BATCH) {
        const rows = await communities.find({
          where: { wardId: In(wardIdList.slice(i, i + BATCH)) },
          select: { id: true, code: true, name: true, wardId: true },
        });
        rows.forEach((c) => existingCodes.add(c.code ? `code:${c.code}` : key(c.wardId, c.name)));
      }
      const newCommunities: Partial<Community>[] = [];
      for (const l of s.l) {
        for (const w of l.w) {
          const wardId = wardFor(w, lgaFor(l)!)!;
          for (const [name, code] of w.u) {
            if (existingCodes.has(`code:${code}`) || existingCodes.has(key(wardId, name))) continue;
            newCommunities.push({
              name,
              code,
              wardId,
              latitude: w.lat ?? undefined,
              longitude: w.lng ?? undefined,
            });
          }
        }
      }
      await insertAll(communities, newCommunities);
      added.communities += newCommunities.length;

      console.log(
        `${s.n.padEnd(26)} ${String(s.l.length).padStart(3)} LGAs  ${String(s.l.reduce((n, l) => n + l.w.length, 0)).padStart(4)} wards  +${newCommunities.length} communities`,
      );
    }

    const totals = await Promise.all([states.count(), lgas.count(), wards.count(), communities.count()]);
    console.log(
      `\nAdded ${added.states} states, ${added.lgas} LGAs, ${added.wards} wards, ${added.communities} communities.`,
    );
    console.log(`Database now has ${totals[0]} states, ${totals[1]} LGAs, ${totals[2]} wards, ${totals[3]} communities.`);
  } finally {
    await db.destroy();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
