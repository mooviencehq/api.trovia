import 'dotenv/config';
import { DataSource } from 'typeorm';
import * as entityModule from '../src/entities';
import { CvTemplate } from '../src/entities/cv.entity';

const templates = [
  { name: 'Classic', slug: 'classic', category: 'Professional', layout: 'classic', accentColor: '#1f2937', fontFamily: 'Georgia', description: 'Traditional single-column CV with serif headings. Best for corporate and academic roles.' },
  { name: 'Modern', slug: 'modern', category: 'Professional', layout: 'modern', accentColor: '#0f766e', fontFamily: 'Inter', description: 'Clean modern layout with a colored header band.' },
  { name: 'Minimal', slug: 'minimal', category: 'Tech', layout: 'minimal', accentColor: '#111827', fontFamily: 'Helvetica', description: 'Stripped-back, whitespace-heavy. Great for tech and design.' },
  { name: 'Sidebar', slug: 'sidebar', category: 'Creative', layout: 'sidebar', accentColor: '#7c3aed', fontFamily: 'Inter', description: 'Two-column with a dark sidebar for skills and contact.' },
  { name: 'Two Column', slug: 'two-column', category: 'Professional', layout: 'two-column', accentColor: '#2563eb', fontFamily: 'Calibri', description: 'Balanced two-column layout for experienced professionals.' },
  { name: 'Elegant', slug: 'elegant', category: 'Executive', layout: 'elegant', accentColor: '#b45309', fontFamily: 'Garamond', description: 'Refined serif design for senior and executive roles.' },
  { name: 'Creative', slug: 'creative', category: 'Creative', layout: 'creative', accentColor: '#db2777', fontFamily: 'Poppins', description: 'Bold colorful header for creative industries.' },
  { name: 'Professional', slug: 'professional', category: 'Professional', layout: 'professional', accentColor: '#1d4ed8', fontFamily: 'Arial', description: 'ATS-safe professional template with clear sections.' },
  { name: 'Compact', slug: 'compact', category: 'Tech', layout: 'compact', accentColor: '#374151', fontFamily: 'Helvetica', description: 'Dense layout that fits more on one page.' },
  { name: 'Academic', slug: 'academic', category: 'Academic', layout: 'academic', accentColor: '#1e3a8a', fontFamily: 'Times New Roman', description: 'Academic CV with publications and research sections.' },
  { name: 'Entry Level', slug: 'entry-level', category: 'Entry', layout: 'entry', accentColor: '#059669', fontFamily: 'Calibri', description: 'Built for graduates and early-career applicants.' },
  { name: 'Executive', slug: 'executive', category: 'Executive', layout: 'executive', accentColor: '#0f172a', fontFamily: 'Georgia', description: 'Executive summary focused layout.' },
  { name: 'Tech', slug: 'tech', category: 'Tech', layout: 'tech', accentColor: '#0891b2', fontFamily: 'Consolas', description: 'Developer-focused with skills matrix and projects.' },
  { name: 'Healthcare', slug: 'healthcare', category: 'Healthcare', layout: 'classic', accentColor: '#0d9488', fontFamily: 'Calibri', description: 'Healthcare professional CV.' },
  { name: 'Finance', slug: 'finance', category: 'Finance', layout: 'professional', accentColor: '#166534', fontFamily: 'Times New Roman', description: 'Finance and accounting CV.' },
  { name: 'Marketing', slug: 'marketing', category: 'Marketing', layout: 'creative', accentColor: '#ea580c', fontFamily: 'Poppins', description: 'Marketing and communications CV.' },
  { name: 'Legal', slug: 'legal', category: 'Legal', layout: 'elegant', accentColor: '#7f1d1d', fontFamily: 'Garamond', description: 'Legal professional CV.' },
  { name: 'Education', slug: 'education', category: 'Education', layout: 'academic', accentColor: '#1e40af', fontFamily: 'Georgia', description: 'Teacher and educator CV.' },
  { name: 'Engineering', slug: 'engineering', category: 'Engineering', layout: 'tech', accentColor: '#4338ca', fontFamily: 'Arial', description: 'Engineering professional CV.' },
  { name: 'Simple ATS', slug: 'simple-ats', category: 'ATS', layout: 'minimal', accentColor: '#000000', fontFamily: 'Arial', description: 'Ultra-simple single column, optimized for ATS parsing.' },
  { name: 'Bold Header', slug: 'bold-header', category: 'Creative', layout: 'modern', accentColor: '#be123c', fontFamily: 'Inter', description: 'Bold colored header with white body.' },
  { name: 'Soft', slug: 'soft', category: 'Professional', layout: 'classic', accentColor: '#64748b', fontFamily: 'Calibri', description: 'Soft neutral tones for a calm professional look.' },
  { name: 'Navy', slug: 'navy', category: 'Executive', layout: 'sidebar', accentColor: '#1e3a8a', fontFamily: 'Georgia', description: 'Navy sidebar for a corporate feel.' },
  { name: 'Green Accent', slug: 'green-accent', category: 'Professional', layout: 'modern', accentColor: '#15803d', fontFamily: 'Inter', description: 'Green accent modern CV.' },
  { name: 'Rose', slug: 'rose', category: 'Creative', layout: 'creative', accentColor: '#e11d48', fontFamily: 'Poppins', description: 'Rose accent creative CV.' },
];

async function main() {
  const db = new DataSource({
    type: 'postgres',
    url: process.env.DATABASE_URL,
    entities: Object.values(entityModule).filter((v) => typeof v === 'function') as Function[],
    synchronize: true,
  });
  await db.initialize();
  const repo = db.getRepository(CvTemplate);
  let added = 0;
  for (const t of templates) {
    if (await repo.findOne({ where: { slug: t.slug } })) continue;
    await repo.save(repo.create({ ...t, isActive: true }));
    added++;
  }
  console.log(`CV templates: ${added} added (${await repo.count()} total)`);
  await db.destroy();
}

main().catch((err) => { console.error(err); process.exit(1); });
