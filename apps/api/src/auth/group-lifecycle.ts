import { ConflictException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';

// Lifecycle changes lock the group exclusively. Operations that admit students
// or add dependencies take a shared lock before reading eligibility.
export async function lockGroup(tx: Prisma.TransactionClient, id: string, exclusive = false) {
  const [group] = await tx.$queryRaw<{ id: string; archivedAt: Date | null }[]>`
    SELECT id, "archivedAt" FROM "CompetitionGroup" WHERE id = ${id}::uuid
    ${exclusive ? Prisma.sql`FOR UPDATE` : Prisma.sql`FOR SHARE`}
  `;
  if (!group) throw new NotFoundException('Competition group was not found');
  return group;
}

export async function lockActiveGroup(tx: Prisma.TransactionClient, id: string) {
  if ((await lockGroup(tx, id)).archivedAt) throw new ConflictException('Restore the competition group first');
}

// The caller already holds the group lock.
export async function requireActiveGrades(tx: Prisma.TransactionClient, groupId: string, gradeIds: string[]) {
  const ids = [...new Set(gradeIds)];
  if (!ids.length) return;
  const grades = await tx.grade.findMany({
    where: { groupId, id: { in: ids } }, select: { archivedAt: true },
  });
  if (grades.length !== ids.length) throw new ForbiddenException('Grade is outside this competition group');
  if (grades.some(grade => grade.archivedAt)) throw new ConflictException('Restore the archived grade first');
}
