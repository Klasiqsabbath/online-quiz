/**
 * Seed script: creates a default clinic_admin and two sample doctors.
 * Run with: npm run db:seed
 */
import { PrismaClient } from '@prisma/client';
import bcrypt from 'bcrypt';

const prisma = new PrismaClient();

async function main() {
  console.info('Seeding database...');

  // Default admin (change password in production!)
  const passwordHash = await bcrypt.hash('Admin@123456', 12);
  await prisma.admin.upsert({
    where: { email: 'admin@hotelclinic.com' },
    update: {},
    create: {
      email: 'admin@hotelclinic.com',
      passwordHash,
      totpSecretEnc: 'SEED_PLACEHOLDER_REPLACE_WITH_REAL_ENCRYPTED_SECRET',
      role: 'clinic_admin',
    },
  });

  // Sample doctors
  await prisma.doctor.createMany({
    skipDuplicates: true,
    data: [
      {
        name: 'Dr. Ama Owusu',
        specialisation: 'General Practice',
        status: 'active',
        bio: 'Experienced general practitioner with 10 years at hotel clinics.',
      },
      {
        name: 'Dr. Kwame Mensah',
        specialisation: 'Internal Medicine',
        status: 'active',
        bio: 'Specialist in internal medicine and preventive care.',
      },
    ],
  });

  console.info('Seeding complete.');
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
