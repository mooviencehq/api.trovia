/**
 * Reads job listings from RSS 2.0, Atom or JSON feeds without extra dependencies.
 * Each listing is reduced to the few fields Trovia needs to show and link to it.
 */
export type FeedItem = { id: string; title: string; description: string; url?: string; publishedAt?: Date };

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };

function decode(text: string) {
  return text
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCharCode(parseInt(n, 16)))
    .replace(/&([a-z]+);/gi, (m, n) => ENTITIES[n.toLowerCase()] ?? m);
}

/** Plain text from HTML: tags removed, whitespace collapsed. */
export function stripHtml(html: string) {
  return decode(decode(html))
    .replace(/<(script|style)[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<br\s*\/?>|<\/p>|<\/li>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n\s*\n+/g, '\n\n')
    .trim();
}

function tag(block: string, name: string) {
  const m = block.match(new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)</${name}>`, 'i'));
  return m ? decode(m[1]).trim() : '';
}

function date(value?: string) {
  if (!value) return undefined;
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? undefined : d;
}

export function parseFeed(body: string, contentType = ''): FeedItem[] {
  const text = body.trim();
  if (contentType.includes('json') || text.startsWith('{') || text.startsWith('[')) {
    const data = JSON.parse(text);
    const list: any[] = Array.isArray(data) ? data : data.items || data.jobs || data.data || data.results || [];
    return list
      .map((j) => ({
        id: String(j.id ?? j.guid ?? j.url ?? j.link ?? j.title ?? ''),
        title: String(j.title ?? j.name ?? '').trim(),
        description: stripHtml(String(j.description ?? j.summary ?? j.content ?? j.content_html ?? '')),
        url: j.url ?? j.link ?? j.apply_url ?? undefined,
        publishedAt: date(j.date_published ?? j.publishedAt ?? j.created_at ?? j.date),
      }))
      .filter((j) => j.title && j.id);
  }

  const items: FeedItem[] = [];
  // RSS 2.0
  for (const m of text.matchAll(/<item[\s>][\s\S]*?<\/item>/gi)) {
    const block = m[0];
    const link = tag(block, 'link');
    const title = stripHtml(tag(block, 'title'));
    items.push({
      id: tag(block, 'guid') || link || title,
      title,
      description: stripHtml(tag(block, 'content:encoded') || tag(block, 'description')),
      url: link || undefined,
      publishedAt: date(tag(block, 'pubDate') || tag(block, 'dc:date')),
    });
  }
  // Atom
  if (!items.length) {
    for (const m of text.matchAll(/<entry[\s>][\s\S]*?<\/entry>/gi)) {
      const block = m[0];
      const href = block.match(/<link[^>]*href="([^"]+)"/i)?.[1];
      const title = stripHtml(tag(block, 'title'));
      items.push({
        id: tag(block, 'id') || href || title,
        title,
        description: stripHtml(tag(block, 'content') || tag(block, 'summary')),
        url: href,
        publishedAt: date(tag(block, 'updated') || tag(block, 'published')),
      });
    }
  }
  return items.filter((i) => i.title && i.id);
}

/** Big towns that job posts mention instead of the state. */
export const CITY_STATE: Record<string, string> = {
  abuja: 'Federal Capital Territory', fct: 'Federal Capital Territory', 'port harcourt': 'Rivers', ibadan: 'Oyo',
  'benin city': 'Edo', warri: 'Delta', asaba: 'Delta', uyo: 'Akwa Ibom', calabar: 'Cross River', jos: 'Plateau',
  ilorin: 'Kwara', abeokuta: 'Ogun', 'ota': 'Ogun', owerri: 'Imo', aba: 'Abia', umuahia: 'Abia', onitsha: 'Anambra',
  awka: 'Anambra', nnewi: 'Anambra', akure: 'Ondo', osogbo: 'Osun', 'ado-ekiti': 'Ekiti', ikeja: 'Lagos', lekki: 'Lagos',
  'victoria island': 'Lagos', yaba: 'Lagos', ikoyi: 'Lagos', maiduguri: 'Borno', sokoto: 'Sokoto', zaria: 'Kaduna',
  minna: 'Niger', makurdi: 'Benue', lokoja: 'Kogi', yola: 'Adamawa', bauchi: 'Bauchi', gombe: 'Gombe', lafia: 'Nasarawa',
  abakaliki: 'Ebonyi', yenagoa: 'Bayelsa', katsina: 'Katsina', dutse: 'Jigawa', damaturu: 'Yobe', jalingo: 'Taraba',
  'birnin kebbi': 'Kebbi', gusau: 'Zamfara',
}
