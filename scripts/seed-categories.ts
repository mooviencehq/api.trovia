/**
 * Seeds the service categories and skills that jobs and worker profiles are filed under.
 *
 *   pnpm seed:categories
 *
 * Safe to run again: categories are matched by slug and skills by name, so only missing rows are
 * added and nothing an admin has edited is overwritten. Reads DATABASE_URL from .env.
 */
import 'dotenv/config';
import { DataSource } from 'typeorm';
import * as entityModule from '../src/entities';
import { Category, Skill } from '../src/entities/category.entity';
import { CategoryType } from '../src/entities/enums';

type Seed = { name: string; type: CategoryType; icon: string; featured?: boolean; description: string; skills: string[] };

const CATEGORIES: Seed[] = [
  { name: 'Plumbing', type: CategoryType.ARTISAN, icon: 'wrench', featured: true, description: 'Pipes, leaks, water heaters, bathroom and kitchen fittings.', skills: ['Pipe installation', 'Leak repair', 'Water heater installation', 'Borehole pump repair', 'Bathroom fittings', 'Drain unblocking'] },
  { name: 'Electrical', type: CategoryType.ARTISAN, icon: 'zap', featured: true, description: 'House wiring, fittings, inverters and solar systems.', skills: ['House wiring', 'Socket and switch repair', 'Inverter installation', 'Solar panel installation', 'Generator repair', 'Lighting installation'] },
  { name: 'Carpentry', type: CategoryType.ARTISAN, icon: 'hammer', featured: true, description: 'Furniture, doors, roofing timber and fitted cabinets.', skills: ['Furniture making', 'Door and window fitting', 'Kitchen cabinets', 'Wardrobe installation', 'Roof timber work'] },
  { name: 'Masonry & Tiling', type: CategoryType.ARTISAN, icon: 'brick-wall', description: 'Block work, plastering, screeding and tiling.', skills: ['Block laying', 'Plastering', 'Floor tiling', 'Wall tiling', 'Interlocking paving', 'POP ceiling'] },
  { name: 'Painting & Decoration', type: CategoryType.ARTISAN, icon: 'paint-roller', description: 'Interior and exterior painting, screeding and wallpaper.', skills: ['Interior painting', 'Exterior painting', 'Wall screeding', 'Wallpaper installation', 'Texture painting'] },
  { name: 'Welding & Fabrication', type: CategoryType.ARTISAN, icon: 'flame', description: 'Gates, burglary proofs, railings and metal structures.', skills: ['Gate fabrication', 'Burglary proof', 'Railings', 'Steel structures', 'Aluminium windows'] },
  { name: 'AC & Refrigeration', type: CategoryType.ARTISAN, icon: 'snowflake', featured: true, description: 'Air conditioner and fridge installation, servicing and repair.', skills: ['AC installation', 'AC servicing', 'Gas refill', 'Refrigerator repair', 'Freezer repair'] },
  { name: 'Auto Mechanic', type: CategoryType.ARTISAN, icon: 'car', description: 'Car servicing, diagnostics, panel beating and auto electrics.', skills: ['Engine repair', 'Car servicing', 'Auto electrics', 'Panel beating', 'Vulcanizing', 'Car diagnostics'] },
  { name: 'Electronics Repair', type: CategoryType.ARTISAN, icon: 'smartphone', description: 'Phones, laptops, TVs and home appliances.', skills: ['Phone repair', 'Laptop repair', 'TV repair', 'Appliance repair', 'CCTV installation'] },
  { name: 'Tailoring & Fashion', type: CategoryType.CREATIVE, icon: 'scissors', description: 'Custom clothing, alterations and fashion design.', skills: ['Native wear', 'Alterations', 'Bridal wear', 'Fashion design', 'Shoe making'] },
  { name: 'Hair & Beauty', type: CategoryType.CREATIVE, icon: 'sparkles', description: 'Hair styling, barbing, makeup and nails.', skills: ['Hair braiding', 'Barbing', 'Makeup artistry', 'Nail technician', 'Gele tying'] },
  { name: 'Events & Catering', type: CategoryType.CREATIVE, icon: 'chef-hat', description: 'Event catering, cakes, decoration and planning.', skills: ['Event catering', 'Cake baking', 'Small chops', 'Event decoration', 'Event planning', 'Ushering'] },
  { name: 'Photography & Video', type: CategoryType.CREATIVE, icon: 'camera', description: 'Event photography, video coverage and editing.', skills: ['Event photography', 'Video coverage', 'Video editing', 'Drone photography'] },
  { name: 'Cleaning', type: CategoryType.DOMESTIC, icon: 'spray-can', featured: true, description: 'Home and office cleaning, fumigation and laundry.', skills: ['House cleaning', 'Office cleaning', 'Post-construction cleaning', 'Fumigation', 'Laundry', 'Upholstery cleaning'] },
  { name: 'Domestic Help', type: CategoryType.DOMESTIC, icon: 'house', description: 'Nannies, housekeepers, cooks and caregivers.', skills: ['Nanny', 'Housekeeper', 'Home cook', 'Elderly care', 'Driver'] },
  { name: 'Gardening & Landscaping', type: CategoryType.MANUAL, icon: 'trees', description: 'Lawn care, landscaping and compound maintenance.', skills: ['Lawn mowing', 'Landscaping', 'Tree cutting', 'Compound maintenance'] },
  { name: 'Moving & Logistics', type: CategoryType.MANUAL, icon: 'truck', description: 'House moving, loading and dispatch riding.', skills: ['House moving', 'Loading and offloading', 'Dispatch riding', 'Truck hire'] },
  { name: 'Security', type: CategoryType.MANUAL, icon: 'shield', description: 'Security guards and event security.', skills: ['Security guard', 'Event security', 'Night watch'] },
  { name: 'Tech & Digital', type: CategoryType.PROFESSIONAL, icon: 'laptop', description: 'Websites, design, social media and IT support.', skills: ['Web development', 'Graphic design', 'Social media management', 'IT support', 'Data entry'] },
  { name: 'Tutoring & Lessons', type: CategoryType.PROFESSIONAL, icon: 'graduation-cap', description: 'Home lessons, exam prep and skills training.', skills: ['Home tutoring', 'WAEC/JAMB prep', 'Music lessons', 'Language lessons'] },
  { name: 'Business Services', type: CategoryType.PROFESSIONAL, icon: 'briefcase', description: 'Bookkeeping, legal, real estate and consulting.', skills: ['Bookkeeping', 'Tax filing', 'CAC registration', 'Real estate agent', 'Business consulting'] },
  { name: 'Computer Services', type: CategoryType.PROFESSIONAL, icon: 'monitor', description: 'Computer setup, repairs, networking and training.', skills: ['Computer repair', 'Software installation', 'Computer networking', 'Printer repair', 'Operating system installation', 'Computer training'] },
  { name: 'Administrative Support', type: CategoryType.PROFESSIONAL, icon: 'clipboard-list', description: 'Virtual assistants, office admin, typing and customer support.', skills: ['Virtual assistant', 'Office administration', 'Typing and transcription', 'Email and calendar management', 'Customer support', 'Inventory management'] },
  { name: 'Digital Services', type: CategoryType.PROFESSIONAL, icon: 'megaphone', description: 'Content, digital marketing, online stores and community management.', skills: ['Content writing', 'Copywriting', 'Digital marketing', 'Search engine optimization', 'Online store setup', 'Podcast editing', 'Community management'] },
  { name: 'Personal Development', type: CategoryType.PROFESSIONAL, icon: 'target', description: 'Coaching, mentoring, public speaking and career guidance.', skills: ['Life coaching', 'Career coaching', 'Interview preparation', 'Public speaking coaching', 'Time management coaching', 'Mentorship'] },
];

const slugify = (s: string) => s.toLowerCase().replace(/&/g, 'and').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

async function main() {
  const db = new DataSource({
    type: 'postgres',
    url: process.env.DATABASE_URL,
    entities: Object.values(entityModule).filter((v) => typeof v === 'function') as Function[],
    synchronize: true,
  });
  await db.initialize();
  const categories = db.getRepository(Category);
  const skills = db.getRepository(Skill);
  let addedCategories = 0;
  let addedSkills = 0;

  for (const seed of CATEGORIES) {
    const slug = slugify(seed.name);
    let category = await categories.findOne({ where: { slug } });
    if (!category) {
      category = await categories.save(
        categories.create({ name: seed.name, slug, type: seed.type, icon: seed.icon, description: seed.description, isFeatured: !!seed.featured }),
      );
      addedCategories++;
    }
    for (const name of seed.skills) {
      if (await skills.findOne({ where: { name } })) continue;
      await skills.save(skills.create({ name, categoryId: category.id }));
      addedSkills++;
    }
  }
  console.log(`Categories: ${addedCategories} added (${await categories.count()} total)`);
  console.log(`Skills: ${addedSkills} added (${await skills.count()} total)`);
  await db.destroy();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
