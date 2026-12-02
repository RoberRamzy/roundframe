import { ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma, StaffRole, WorkspaceSeason } from '@prisma/client';
import { Database } from '../database/database.module';
import { digest, randomToken } from './credentials';
import { lockGroup, requireActiveGrades } from './group-lifecycle';
import { audit, groupOf, lockStaff, StaffPrincipal } from './principal';

type Assignment = { role: StaffRole; gradeIds: string[] };

export async function issueWorkspaceInvite(tx: Prisma.TransactionClient, groupId: string,
  input: Assignment & { email: string; displayName: string }) {
  const token = randomToken();
  const expiresAt = new Date(Date.now() + 86400000);
  await tx.workspaceInvite.deleteMany({ where: { groupId, email: input.email } });
  await tx.workspaceInvite.create({ data: { ...input, groupId, expiresAt, tokenHash: digest(token) } });
  return { token, expiresAt };
}

@Injectable()
export class WorkspaceService {
  constructor(private readonly db: Database) {}

  async groups(actor: StaffPrincipal) {
    const memberships = await this.db.workspaceMember.findMany({
      where: { staffId: actor.id },
      select: { role: true, group: { select: { id: true, name: true, rosterKey: true, archivedAt: true, season: true } } },
      orderBy: { group: { name: 'asc' } },
    });
    return memberships.map(({ role, group: { rosterKey, ...group } }) => ({
      ...group, role, ...(role === 'SUPER_ADMIN' ? { rosterKey } : {}),
    }));
  }

  changeAppearance(actor: StaffPrincipal, season: WorkspaceSeason) {
    return this.db.$transaction(async tx => {
      await lockStaff(tx, actor);
      const groupId = groupOf(actor);
      if ((await lockGroup(tx, groupId, true)).archivedAt) throw new ConflictException('This workspace is archived');
      const updated = await tx.competitionGroup.update({ where: { id: groupId }, data: { season }, select: { season: true } });
      await audit(tx, actor, 'WORKSPACE_APPEARANCE_CHANGED', { season });
      return updated;
    });
  }

  members(actor: StaffPrincipal) {
    return this.db.workspaceMember.findMany({
      where: { groupId: groupOf(actor) },
      select: { role: true, staff: { select: { id: true, fullName: true, username: true,
        grades: { where: { grade: { groupId: groupOf(actor) } }, select: { gradeId: true } },
      } } },
      orderBy: { staff: { username: 'asc' } },
    });
  }

  private async cohorts(tx: Prisma.TransactionClient, groupId: string, input: Assignment) {
    const gradeIds = input.role === 'SUPER_ADMIN' ? [] : [...new Set(input.gradeIds)];
    await requireActiveGrades(tx, groupId, gradeIds);
    if (await tx.grade.count({ where: { groupId, guestOnly: false, id: { in: gradeIds } } }) !== gradeIds.length) throw new ForbiddenException();
    return gradeIds;
  }

  invite(actor: StaffPrincipal, input: Assignment & { email: string; displayName: string }) {
    return this.db.$transaction(async tx => {
      await lockStaff(tx, actor);
      const groupId = groupOf(actor);
      const group = await lockGroup(tx, groupId, true);
      if (group.archivedAt) throw new ConflictException('This workspace is archived');
      if (await tx.workspaceMember.count({ where: { groupId, staff: { username: input.email } } })) {
        throw new ConflictException('This person already belongs to the workspace');
      }
      const gradeIds = await this.cohorts(tx, groupId, input);
      const invitation = await issueWorkspaceInvite(tx, groupId, { ...input, gradeIds });
      await audit(tx, actor, 'WORKSPACE_INVITE_ISSUED', { role: input.role });
      return invitation;
    });
  }

  changeMember(actor: StaffPrincipal, staffId: string, input?: Assignment) {
    if (staffId === actor.id) throw new ConflictException('Ask another owner to change your workspace access');
    return this.db.$transaction(async tx => {
      await lockStaff(tx, actor);
      const groupId = groupOf(actor);
      await lockGroup(tx, groupId, true);
      const key = { groupId_staffId: { groupId, staffId } };
      const membership = await tx.workspaceMember.findUnique({ where: key });
      if (!membership) throw new NotFoundException('Workspace member was not found');
      const gradeIds = input ? await this.cohorts(tx, groupId, input) : [];
      await tx.servantGrade.deleteMany({ where: { servantId: staffId, grade: { groupId } } });
      if (input) {
        await tx.workspaceMember.update({ where: key, data: { role: input.role } });
        await tx.servantGrade.createMany({ data: gradeIds.map(gradeId => ({ gradeId, servantId: staffId })) });
      } else {
        await tx.workspaceMember.delete({ where: key });
      }
      await audit(tx, actor, input ? 'WORKSPACE_MEMBER_CHANGED' : 'WORKSPACE_MEMBER_REMOVED', { staffId });
    });
  }
}
