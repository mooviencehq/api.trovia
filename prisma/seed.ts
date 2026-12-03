import {
  AccountType,
  ApplicationStatus,
  CategoryType,
  JobStatus,
  PrismaClient,
} from '@prisma/client';
import * as bcrypt from 'bcrypt';

const prisma = new PrismaClient();

const locations = [
  {
    state: { name: 'Lagos', code: 'LA' },
    lgas: [
      {
        name: 'Ikeja',
        wards: [
          {
            name: 'Ikeja GRA',
            communities: ['Ikeja GRA', 'Opebi', 'Allen Avenue'],
          },
          { name: 'Ojodu', communities: ['Ojodu Berger', 'Akiode'] },
        ],
      },
      {
        name: 'Eti-Osa',
        wards: [
          {
            name: 'Lekki',
            communities: ['Lekki Phase 1', 'Ikate', 'Chevron Drive'],
          },
          {
            name: 'Victoria Island',
            communities: ['Victoria Island', 'Ikoyi'],
          },
        ],
      },
      {
        name: 'Surulere',
        wards: [
          { name: 'Ojuelegba', communities: ['Ojuelegba', 'Aguda'] },
        ],
      },
    ],
  },
  {
    state: { name: 'Federal Capital Territory', code: 'FCT' },
    lgas: [
      {
        name: 'Abuja Municipal',
        wards: [
          { name: 'Wuse', communities: ['Wuse 2', 'Wuse Zone 4', 'Utako'] },
          { name: 'Garki', communities: ['Garki 1', 'Garki 2', 'Area 11'] },
        ],
      },
      {
        name: 'Bwari',
        wards: [
          { name: 'Kubwa', communities: ['Kubwa', 'Dutse Alhaji'] },
        ],
      },
    ],
  },
  {
    state: { name: 'Rivers', code: 'RV' },
    lgas: [
      {
        name: 'Port Harcourt',
        wards: [
          { name: 'Diobu', communities: ['Diobu', 'Rumuokoro'] },
          { name: 'GRA', communities: ['GRA Phase 2', 'Peter Odili Road'] },
        ],
      },
    ],
  },
];

const categories: Array<{
  name: string;
  slug: string;
  type: CategoryType;
  icon: string;
  skills: string[];
}> = [
  { name: 'Carpentry', slug: 'carpentry', type: 'ARTISAN', icon: 'hammer', skills: ['Cabinet making', 'Furniture repair', 'Door installation', 'Finishing'] },
  { name: 'Plumbing', slug: 'plumbing', type: 'ARTISAN', icon: 'wrench', skills: ['Pipe repair', 'Bathroom fitting', 'Water heater', 'Leak repair'] },
  { name: 'Electrical', slug: 'electrical', type: 'ARTISAN', icon: 'zap', skills: ['Wiring', 'Socket repair', 'Inverter installation', 'Lighting'] },
  { name: 'Tailoring', slug: 'tailoring', type: 'ARTISAN', icon: 'scissors', skills: ['Native wear', 'Alterations', 'Bridal', 'Uniforms'] },
  { name: 'Mechanics', slug: 'mechanics', type: 'ARTISAN', icon: 'car', skills: ['Engine repair', 'Auto electrical', 'Brake service', 'Diagnostics'] },
  { name: 'Cleaning', slug: 'cleaning', type: 'DOMESTIC', icon: 'sparkles', skills: ['Deep cleaning', 'Office cleaning', 'Post-construction', 'Laundry'] },
  { name: 'Cooking', slug: 'cooking', type: 'DOMESTIC', icon: 'chef-hat', skills: ['Nigerian cuisine', 'Event catering', 'Meal prep', 'Pastry'] },
  { name: 'Childcare', slug: 'childcare', type: 'DOMESTIC', icon: 'baby', skills: ['Nanny', 'Babysitting', 'School runs', 'Newborn care'] },
  { name: 'Elderly Care', slug: 'elderly-care', type: 'DOMESTIC', icon: 'heart', skills: ['Companion care', 'Mobility support', 'Medication reminders'] },
  { name: 'Tutoring', slug: 'tutoring', type: 'PROFESSIONAL', icon: 'graduation-cap', skills: ['Mathematics', 'English', 'Science', 'Exam prep'] },
  { name: 'IT Support', slug: 'it-support', type: 'PROFESSIONAL', icon: 'monitor', skills: ['Networking', 'Laptop repair', 'Software setup', 'CCTV'] },
  { name: 'Accounting', slug: 'accounting', type: 'PROFESSIONAL', icon: 'calculator', skills: ['Bookkeeping', 'Tax filing', 'Payroll', 'Audit'] },
  { name: 'Legal Advice', slug: 'legal-advice', type: 'PROFESSIONAL', icon: 'scale', skills: ['Contracts', 'Property law', 'Business registration'] },
  { name: 'Construction', slug: 'construction', type: 'MANUAL', icon: 'hard-hat', skills: ['Masonry', 'Tiling', 'Painting', 'Roofing'] },
  { name: 'Moving', slug: 'moving', type: 'MANUAL', icon: 'truck', skills: ['House moving', 'Office relocation', 'Packing'] },
  { name: 'Gardening', slug: 'gardening', type: 'MANUAL', icon: 'trees', skills: ['Landscaping', 'Lawn care', 'Tree trimming'] },
  { name: 'Delivery', slug: 'delivery', type: 'MANUAL', icon: 'bike', skills: ['Same-day delivery', 'Bulk delivery', 'Errands'] },
  { name: 'Photography', slug: 'photography', type: 'CREATIVE', icon: 'camera', skills: ['Weddings', 'Portraits', 'Events', 'Product photography'] },
  { name: 'Graphic Design', slug: 'graphic-design', type: 'CREATIVE', icon: 'palette', skills: ['Branding', 'Social media', 'Flyers', 'UI design'] },
  { name: 'Event Planning', slug: 'event-planning', type: 'CREATIVE', icon: 'calendar', skills: ['Weddings', 'Corporate events', 'Decor', 'Vendor management'] },
];

async function seedLocations() {
  for (const entry of locations) {
    const state = await prisma.state.upsert({
      where: { name: entry.state.name },
      update: { code: entry.state.code },
      create: entry.state,
    });
    for (const lgaEntry of entry.lgas) {
      const lga = await prisma.lga.upsert({
        where: { stateId_name: { stateId: state.id, name: lgaEntry.name } },
        update: {},
        create: { name: lgaEntry.name, stateId: state.id },
      });
      for (const wardEntry of lgaEntry.wards) {
        const ward = await prisma.ward.upsert({
          where: { lgaId_name: { lgaId: lga.id, name: wardEntry.name } },
          update: {},
          create: { name: wardEntry.name, lgaId: lga.id },
        });
        for (const communityName of wardEntry.communities) {
          await prisma.community.upsert({
            where: { wardId_name: { wardId: ward.id, name: communityName } },
            update: {},
            create: {
              name: communityName,
              wardId: ward.id,
              latitude: 6.5244 + Math.random() * 0.2,
              longitude: 3.3792 + Math.random() * 0.2,
            },
          });
        }
      }
    }
  }
}

async function seedCategories() {
  for (const entry of categories) {
    const category = await prisma.category.upsert({
      where: { slug: entry.slug },
      update: { name: entry.name, type: entry.type, icon: entry.icon },
      create: {
        name: entry.name,
        slug: entry.slug,
        type: entry.type,
        icon: entry.icon,
      },
    });
    for (const skill of entry.skills) {
      const existing = await prisma.skill.findUnique({ where: { name: skill } });
      if (existing) {
        await prisma.skill.update({
          where: { id: existing.id },
          data: { categoryId: category.id },
        });
      } else {
        await prisma.skill.create({
          data: { name: skill, categoryId: category.id },
        });
      }
    }
  }
}

async function seedAccounts() {
  const password = await bcrypt.hash('Password123!', 12);

  const admin = await prisma.user.upsert({
    where: { email: 'admin@trovia.com' },
    update: {},
    create: {
      email: 'admin@trovia.com',
      phone: '+2348000000001',
      fullName: 'Amara Okafor',
      passwordHash: password,
      accountType: AccountType.ADMIN,
      emailVerified: true,
      phoneVerified: true,
      trustScore: 100,
      wallet: { create: {} },
    },
  });

  const client = await prisma.user.upsert({
    where: { email: 'tunde@example.com' },
    update: {},
    create: {
      email: 'tunde@example.com',
      phone: '+2348011111111',
      fullName: 'Tunde Adebayo',
      passwordHash: password,
      accountType: AccountType.CLIENT,
      emailVerified: true,
      phoneVerified: true,
      trustScore: 80,
      clientProfile: {
        create: {
          companyName: 'Adeola Home & Co.',
          industry: 'Home services',
          companySize: '11-50',
        },
      },
      wallet: { create: { balance: 500000, availableBalance: 500000 } },
    },
  });

  const worker = await prisma.user.upsert({
    where: { email: 'chinedu@example.com' },
    update: {},
    create: {
      email: 'chinedu@example.com',
      phone: '+2348022222222',
      fullName: 'Chinedu Okafor',
      passwordHash: password,
      accountType: AccountType.WORKER,
      emailVerified: true,
      phoneVerified: true,
      trustScore: 72,
      workerProfile: {
        create: {
          headline: 'Master carpenter & cabinet maker',
          bio: 'I build custom kitchens, wardrobes and furniture with a focus on clean finishing.',
          yearsExperience: 8,
          hourlyRate: 5000,
          availability: 'Mon - Sat, 8am - 6pm',
          averageRating: 4.8,
          reviewCount: 24,
          completedJobs: 32,
        },
      },
      wallet: { create: { balance: 425000, availableBalance: 425000 } },
    },
  });

  await prisma.wallet.upsert({
    where: { userId: admin.id },
    update: {},
    create: { userId: admin.id },
  });

  const ikeja = await prisma.community.findFirst({
    where: { name: 'Ikeja GRA' },
    include: { ward: { include: { lga: true } } },
  });

  if (ikeja) {
    await prisma.user.update({
      where: { id: worker.id },
      data: {
        stateId: ikeja.ward.lga.stateId,
        lgaId: ikeja.ward.lgaId,
        wardId: ikeja.wardId,
        communityId: ikeja.id,
        locationVerified: true,
        locationVerifiedAt: new Date(),
      },
    });

    const carpentry = await prisma.category.findUnique({
      where: { slug: 'carpentry' },
    });
    if (carpentry) {
      const skills = await prisma.skill.findMany({
        where: { categoryId: carpentry.id },
      });
      const profile = await prisma.workerProfile.findUnique({
        where: { userId: worker.id },
      });
      if (profile) {
        for (const skill of skills) {
          await prisma.workerSkill.upsert({
            where: {
              workerId_skillId: { workerId: profile.id, skillId: skill.id },
            },
            update: {},
            create: { workerId: profile.id, skillId: skill.id },
          });
        }
      }

      const existingJob = await prisma.job.findFirst({
        where: { clientId: client.id, title: 'Kitchen cabinet installation' },
      });
      if (!existingJob) {
        const job = await prisma.job.create({
          data: {
            reference: 'JOB-1048',
            slug: 'kitchen-cabinet-installation',
            clientId: client.id,
            title: 'Kitchen cabinet installation',
            description:
              'Need an experienced carpenter to install custom kitchen cabinets in a 3-bedroom flat. Materials are already purchased. Must be neat and able to finish within two weeks.',
            categoryId: carpentry.id,
            stateId: ikeja.ward.lga.stateId,
            lgaId: ikeja.ward.lgaId,
            wardId: ikeja.wardId,
            communityId: ikeja.id,
            radiusKm: 10,
            minBudget: 150000,
            maxBudget: 180000,
            workersNeeded: 1,
            duration: '2 weeks',
            status: JobStatus.OPEN,
            visibility: 'FEATURED',
            isFeatured: true,
            publishedAt: new Date(),
            applicationCount: 1,
            skills: { create: skills.slice(0, 3).map((skill) => ({ skillId: skill.id })) },
          },
        });
        await prisma.application.create({
          data: {
            jobId: job.id,
            workerId: worker.id,
            status: ApplicationStatus.SUBMITTED,
            coverLetter: 'I have 8 years of experience with custom kitchen cabinets.',
            proposedAmount: 170000,
          },
        });
        await prisma.clientProfile.update({
          where: { userId: client.id },
          data: { jobsPosted: 1 },
        });
      }
    }
  }

  const settings = [
    { key: 'commission_percent', value: 10 },
    { key: 'plans', value: { free: 0, professional: 2000, business: 5000 } },
    { key: 'promotions', value: { featured: 5000, urgent: 3000, sponsored: 10000 } },
  ];
  for (const setting of settings) {
    await prisma.platformSetting.upsert({
      where: { key: setting.key },
      update: { value: setting.value },
      create: { key: setting.key, value: setting.value },
    });
  }
}

async function main() {
  await seedLocations();
  await seedCategories();
  await seedAccounts();
  // eslint-disable-next-line no-console
  console.log('Seed complete. Demo login: chinedu@example.com / Password123!');
}

main()
  .catch((error) => {
    // eslint-disable-next-line no-console
    console.error(error);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
