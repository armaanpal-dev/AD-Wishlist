import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

async function main() {
  console.log(await prisma.wishlistItem.findMany({ where: { variantId: '43592050606139' }, include: { wishlist: true } }));
  console.log(await prisma.wishlistEvent.findMany());
  console.log(await prisma.settings.findMany());
}
main().finally(() => prisma.$disconnect());
