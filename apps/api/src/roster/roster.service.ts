import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { Workbook } from 'exceljs';
import { z } from 'zod';
import { digest, randomToken } from '../auth/credentials';
import { audit, gradeScope, groupOf, lockStaff, requireGrade, StaffPrincipal } from '../auth/principal';
import { lockActiveGroup, lockGroup, requireActiveGrades } from '../auth/group-lifecycle';
import { Database, isDatabaseError } from '../database/database.module';
import { studentImport, studentInput, studentPatch } from './roster.input';

const studentFields = { id: true, gradeId: true, fullName: true, displayLabel: true, status: true } as const;
const lifecycleFields = { id: true, name: true, archivedAt: true } as const;
type LifecycleAction = 'archive' | 'restore' | 'delete';
@Injectable()
export class RosterService {
  constructor(private readonly db: Database) {}

  async grades(actor: StaffPrincipal) {
    const ids = await gradeScope(this.db, actor);
    const grades = await this.db.grade.findMany({
      where: { groupId: groupOf(actor), guestOnly: false, id: ids ? { in: ids } : undefined },
      select: { ...lifecycleFields, group: { select: { archivedAt: true } } },
      orderBy: { name: 'asc' },
    });
    return grades.map(({ group, ...grade }) => ({ ...grade, groupArchived: group.archivedAt !== null }));
  }

  async saveGrade(actor: StaffPrincipal, name: string, id?: string) {
    try {
      return await this.db.$transaction(async (tx) => {
        await lockStaff(tx, actor);
        if (!id) await lockActiveGroup(tx, groupOf(actor));
        const grade = id
          ? await tx.grade.update({ where: { id, groupId: groupOf(actor), guestOnly: false }, data: { name }, select: lifecycleFields })
          : await tx.grade.create({ data: { name, groupId: groupOf(actor) }, select: lifecycleFields });
        await audit(tx, actor, id ? 'GRADE_UPDATED' : 'GRADE_CREATED', { gradeId: grade.id });
        return grade;
      });
    } catch (error) {
      if (isDatabaseError(error, 'P2002')) throw new ConflictException('A grade already has this name');
      if (isDatabaseError(error, 'P2025')) throw new NotFoundException('Grade was not found');
      throw error;
    }
  }

  async changeLifecycle(actor: StaffPrincipal, id: string, action: LifecycleAction) {
    const groupId = groupOf(actor);
    try {
      await this.db.$transaction(async tx => {
        await lockStaff(tx, actor);
        await lockGroup(tx, groupId, true);
        const grade = await tx.grade.findUnique({ where: { id, groupId, guestOnly: false }, select: lifecycleFields });
        if (!grade) throw new NotFoundException('Cohort was not found');
        if (action === 'delete') {
          const { _count } = await tx.grade.findUniqueOrThrow({
            where: { id }, select: { _count: { select: {
              students: true, servants: true, questions: true, competitions: true, attempts: true,
            } } },
          });
          const blockers = Object.entries(_count).filter(([, count]) => count > 0).map(([key]) => key);
          if (blockers.length) throw new ConflictException({ message: 'Cohort has linked records.', blockers });
          await tx.grade.delete({ where: { id } });
        } else {
          if ((grade.archivedAt !== null) === (action === 'archive')) return;
          const [clock] = await tx.$queryRaw<{ now: Date }[]>`SELECT clock_timestamp() AS now`;
          if (action === 'archive' && await tx.competition.count({
            where: { groupId, status: { in: ['ACTIVE', 'SCHEDULED'] }, closesAt: { gt: clock.now }, grades: { some: { gradeId: id } } },
          })) throw new ConflictException('Close linked open or scheduled competitions before archiving.');
          await tx.grade.update({ where: { id }, data: { archivedAt: action === 'archive' ? clock.now : null } });
        }
        await audit(tx, actor, 'COHORT_' + { archive: 'ARCHIVED', restore: 'RESTORED', delete: 'DELETED' }[action], { gradeId: id });
      });
    } catch (error) {
      if (isDatabaseError(error, 'P2003')) throw new ConflictException('This cohort acquired a linked record. Refresh and try again.');
      throw error;
    }
  }

  async students(actor: StaffPrincipal, gradeId?: string) {
    const scope = await gradeScope(this.db, actor);
    if (gradeId) await requireGrade(this.db, actor, gradeId);
    return this.db.student.findMany({
      where: { grade: { groupId: groupOf(actor), guestOnly: false }, gradeId: gradeId || (scope ? { in: scope } : undefined) },
      select: studentFields,
      orderBy: [{ fullName: 'asc' }, { displayLabel: 'asc' }],
    });
  }

  private async requireRosterGrade(tx: Prisma.TransactionClient, gradeId: string) {
    if (!await tx.grade.count({ where: { id: gradeId, guestOnly: false } })) throw new NotFoundException('Cohort was not found');
  }

  private async lockStudents(tx: Prisma.TransactionClient, ids: string[]) {
    await tx.$queryRaw`SELECT id FROM "Student" WHERE id IN (${Prisma.join(ids.map((id) => Prisma.sql`${id}::uuid`))}) ORDER BY id FOR UPDATE`;
  }

  async createStudent(actor: StaffPrincipal, data: z.infer<typeof studentInput>) {
    if (data.status === 'ACTIVE') throw new BadRequestException('Activate the student with an activation handout first');
    try {
      return await this.db.$transaction(async (tx) => {
        await lockStaff(tx, actor);
        await lockActiveGroup(tx, groupOf(actor));
        await requireGrade(tx, actor, data.gradeId);
        await requireActiveGrades(tx, groupOf(actor), [data.gradeId]);
        await this.requireRosterGrade(tx, data.gradeId);
        const student = await tx.student.create({ data, select: studentFields });
        await audit(tx, actor, 'STUDENT_CREATED', { studentId: student.id, gradeId: student.gradeId });
        return student;
      });
    } catch (error) {
      if (isDatabaseError(error, 'P2002')) throw new ConflictException('This display label already exists in the grade');
      if (isDatabaseError(error, 'P2003')) throw new NotFoundException('Grade was not found');
      throw error;
    }
  }

  async updateStudent(actor: StaffPrincipal, id: string, input: z.infer<typeof studentPatch>) {
    try {
      return await this.db.$transaction(async (tx) => {
        await lockStaff(tx, actor);
        const group = await lockGroup(tx, groupOf(actor));
        await this.lockStudents(tx, [id]);
        const original = await tx.student.findUnique({ where: { id } });
        if (!original) throw new NotFoundException('Student was not found');
        await requireGrade(tx, actor, original.gradeId);
        await this.requireRosterGrade(tx, original.gradeId);
        if (input.gradeId && input.gradeId !== original.gradeId) {
          if (group.archivedAt) throw new ConflictException('Restore the competition group first');
          await requireGrade(tx, actor, input.gradeId);
          await requireActiveGrades(tx, group.id, [input.gradeId]);
          await this.requireRosterGrade(tx, input.gradeId);
        }
        if (input.status === 'ACTIVE' && !original.pinHash) {
          throw new BadRequestException('Activate the student with an activation handout first');
        }
        const resets = input.status === 'PENDING_ACTIVATION';
        const moved = input.gradeId !== undefined && input.gradeId !== original.gradeId;
        const student = await tx.student.update({
          where: { id },
          data: {
            ...input,
            ...(resets ? { pinHash: null, activationCodeUsedAt: null } : {}),
            ...(resets || moved || input.status === 'SUSPENDED' ? { activationCodeHash: null } : {}),
          },
          select: studentFields,
        });
        if (resets || moved || input.status === 'SUSPENDED') {
          await tx.session.updateMany({ where: { studentId: id, revokedAt: null }, data: { revokedAt: new Date() } });
        }
        await audit(tx, actor, 'STUDENT_UPDATED', { studentId: id, gradeId: student.gradeId, status: student.status });
        return student;
      });
    } catch (error) {
      if (isDatabaseError(error, 'P2002')) throw new ConflictException('This display label already exists in the grade');
      if (isDatabaseError(error, 'P2003')) throw new NotFoundException('Grade was not found');
      throw error;
    }
  }

  async import(actor: StaffPrincipal, input: z.infer<typeof studentImport>) {
    const { gradeId, students, dryRun } = input;
    try {
      return await this.db.$transaction(async (tx) => {
        await lockStaff(tx, actor);
        await lockActiveGroup(tx, groupOf(actor));
        await requireGrade(tx, actor, gradeId);
        await requireActiveGrades(tx, groupOf(actor), [gradeId]);
      await this.requireRosterGrade(tx, gradeId);
        const grade = await tx.grade.findUnique({ where: { id: gradeId }, select: { id: true } });
        if (!grade) throw new NotFoundException('Grade was not found');
        const labels = students.map((row) => row.displayLabel);
        const duplicates = new Set(await tx.student.findMany({
          where: { gradeId, displayLabel: { in: labels } },
          select: { displayLabel: true },
        }).then((rows) => rows.map((row) => row.displayLabel)));
        const seen = new Set<string>();
        const errors: string[] = [];
        labels.forEach((label, index) => {
          if (seen.has(label) || duplicates.has(label)) errors.push(`Row ${index + 1}: duplicate display label "${label}"`);
          seen.add(label);
        });
        if (errors.length) throw new ConflictException(errors);
        if (dryRun) return { count: students.length };

        const imported = await tx.student.createMany({ data: students.map((student) => ({ ...student, gradeId })) });
        await audit(tx, actor, 'ROSTER_IMPORTED', { gradeId, count: imported.count });
        return imported;
      });
    } catch (error) {
      if (isDatabaseError(error, 'P2002')) throw new ConflictException('A display label already exists in the grade');
      throw error;
    }
  }

  async reset(actor: StaffPrincipal, id: string) {
    return this.db.$transaction(async (tx) => {
      await lockStaff(tx, actor);
      await this.lockStudents(tx, [id]);
      const student = await tx.student.findUnique({ where: { id }, select: studentFields });
      if (!student) throw new NotFoundException('Student was not found');
      await requireGrade(tx, actor, student.gradeId);
      await this.requireRosterGrade(tx, student.gradeId);
      if (student.status === 'SUSPENDED') throw new ConflictException('Resolve the suspension before resetting the PIN');
      const next = await tx.student.update({
        where: { id },
        data: { status: 'PENDING_ACTIVATION', pinHash: null, activationCodeHash: null, activationCodeUsedAt: null },
        select: studentFields,
      });
      await tx.session.updateMany({ where: { studentId: id, revokedAt: null }, data: { revokedAt: new Date() } });
      await audit(tx, actor, 'PIN_RESET', { studentId: id, gradeId: student.gradeId });
      return next;
    });
  }

  async handout(actor: StaffPrincipal, gradeId: string, studentIds: string[]) {
    return this.db.$transaction(async (tx) => {
      await lockStaff(tx, actor);
      await lockActiveGroup(tx, groupOf(actor));
      await requireGrade(tx, actor, gradeId);
      await requireActiveGrades(tx, groupOf(actor), [gradeId]);
      await this.requireRosterGrade(tx, gradeId);
      await this.lockStudents(tx, studentIds);
      const roster = await tx.student.findMany({ where: { id: { in: studentIds } }, select: studentFields });
      if (roster.length !== studentIds.length || roster.some((student) => student.gradeId !== gradeId)) {
        throw new ForbiddenException('Choose students in the selected grade');
      }
      if (roster.some((student) => student.status !== 'PENDING_ACTIVATION')) {
        throw new ConflictException('Choose students who are pending activation');
      }
      const workbook = new Workbook();
      const sheet = workbook.addWorksheet('Activation');
      sheet.addRow(['Name', 'One-time password']);
      sheet.getColumn(1).width = 42;
      sheet.getColumn(2).width = 32;
      sheet.getRow(1).font = { bold: true };

      const credentials = roster.sort((a, b) => a.displayLabel.localeCompare(b.displayLabel)).map((student) => {
        const code = randomToken(12);
        sheet.addRow([student.displayLabel, code]);
        return Prisma.sql`(${student.id}::uuid, ${digest(code)})`;
      });
      const bytes = await workbook.xlsx.writeBuffer();
      await tx.$executeRaw`
        UPDATE "Student" AS student
        SET "activationCodeHash" = codes.hash, "updatedAt" = clock_timestamp()
        FROM (VALUES ${Prisma.join(credentials)}) AS codes(id, hash)
        WHERE student.id = codes.id
      `;
      await audit(tx, actor, 'ACTIVATION_HANDOUT_ISSUED', { gradeId, studentIds });
      return Buffer.from(bytes);
    });
  }

}
