import 'dotenv/config';
import { DataSource } from 'typeorm';
import * as entityModule from '../src/entities';
import { InvoiceTemplate } from '../src/entities/invoice.entity';

const layouts = ['classic', 'modern', 'minimal', 'corporate', 'elegant', 'compact', 'creative', 'professional', 'simple', 'bold'];
const colors = ['#1f2937', '#0f766e', '#2563eb', '#7c3aed', '#b45309', '#059669', '#db2777', '#1d4ed8', '#374151', '#1e3a8a', '#ea580c', '#0d9488'];
const fonts = ['Georgia', 'Inter', 'Helvetica', 'Calibri', 'Garamond', 'Arial', 'Poppins', 'Times New Roman'];

const names = [
  'Classic', 'Modern', 'Minimal', 'Corporate', 'Elegant', 'Compact', 'Creative', 'Professional', 'Simple', 'Bold',
  'Navy', 'Green Accent', 'Rose', 'Soft', 'Tech', 'Finance', 'Healthcare', 'Legal', 'Marketing', 'Education',
  'Executive', 'Fresh', 'Dark', 'Airy',
];

const templates = names.map((name, i) => ({
  name,
  slug: name.toLowerCase().replace(/\s+/g, '-'),
  category: i < 10 ? 'Business' : 'Industry',
  layout: layouts[i % layouts.length],
  accentColor: colors[i % colors.length],
  fontFamily: fonts[i % fonts.length],
  description: `${name} invoice template.`,
}));

async function main() {
  const db = new DataSource({
    type: 'postgres',
    url: process.env.DATABASE_URL,
    entities: Object.values(entityModule).filter((v) => typeof v === 'function') as Function[],
    synchronize: true,
  });
  await db.initialize();
  const repo = db.getRepository(InvoiceTemplate);
  let added = 0;
  for (const t of templates) {
    if (await repo.findOne({ where: { slug: t.slug } })) continue;
    await repo.save(repo.create({ ...t, isActive: true }));
    added++;
  }
  console.log(`Invoice templates: ${added} added (${await repo.count()} total)`);
  await db.destroy();
}

main().catch((err) => { console.error(err); process.exit(1); });