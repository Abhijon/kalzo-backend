import { prisma } from "../lib/prisma";

export function findRoleByName(name: string) {
  return prisma.role.findUnique({ where: { name } });
}

export async function findUserRoleName(userId: string): Promise<string | null> {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { deletedAt: true, role: { select: { name: true } } },
  });
  if (!user || user.deletedAt) return null;
  return user.role.name ?? null;
}
