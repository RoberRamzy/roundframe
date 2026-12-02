import { ConflictException, HttpException, Injectable, UnauthorizedException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type { Request } from 'express';
import { Database } from '../database/database.module';
import { checkPassword, digest, hashPassword, randomToken } from './credentials';
import { audit, DEFAULT_GROUP_ID, Principal } from './principal';
import { lockGroup } from './group-lifecycle';
import { databaseTime, effectiveStatus } from '../competition/competition-data';
import { lockCompetition } from '../competition/attempt.service';

export const cookieName = 'rf_session';
export const guestCookie = 'rf_guest';

export function sessionToken(req: Request, cookie = cookieName) {
  const values = req.headers.cookie?.split(';').map((part) => part.trim()) ?? [];
  const token = values.find((part) => part.startsWith(`${cookie}=`))?.slice(cookie.length + 1);
  return token && /^[A-Za-z0-9_-]{43}$/.test(token) ? token : undefined;
}

type StudentLogin = { gradeId: string; groupId: string; invite?: string; studentId: string; pin: string; activationCode?: string };
type StaffLogin = { username: string; password: string };
type StaffSetup = StaffLogin & { setupCode: string };

@Injectable()
export class AuthService {
  constructor(private readonly db: Database) {}

  async throttle(scope: string, subject: string, limit: number, seconds: number) {
    const key = digest(`${scope}:${subject}`);
    const [row] = await this.db.$queryRaw<{ count: number }[]>`
      INSERT INTO "AuthLimit" ("key", "count", "expiresAt")
      VALUES (${key}, 1, clock_timestamp() + ${seconds} * INTERVAL '1 second')
      ON CONFLICT ("key") DO UPDATE SET
        "count" = CASE WHEN "AuthLimit"."expiresAt" <= clock_timestamp()
                       THEN 1 ELSE LEAST("AuthLimit"."count" + 1, ${limit + 1}) END,
        "expiresAt" = CASE WHEN "AuthLimit"."expiresAt" <= clock_timestamp()
                       THEN clock_timestamp() + ${seconds} * INTERVAL '1 second' ELSE "AuthLimit"."expiresAt" END
      RETURNING "count"
    `;
    if (row.count > limit) throw new HttpException('Too many attempts. Please try again later.', 429);
  }

  async studentSignIn(input: StudentLogin, ip: string, request: Request) {
    await this.throttle('student-ip', ip, 180, 60);
    const throttleScope = input.activationCode === undefined ? 'student-login' : 'student-activation';
    await this.throttle(throttleScope, input.studentId, 8, 600);
    const groupId = input.groupId;
    if (!await this.rosterAllowed(request, groupId, input.invite)) throw new UnauthorizedException();
    const where = { id: input.studentId, gradeId: input.gradeId, grade: { groupId, guestOnly: false, archivedAt: null, group: { archivedAt: null } } };
    const student = await this.db.student.findFirst({ where, include: { grade: { select: { groupId: true } } } });
    const invalid = () => new UnauthorizedException('Invalid credentials');
    if (input.activationCode !== undefined) {
      if (student?.status !== 'PENDING_ACTIVATION' ||
          student.activationCodeHash !== digest(input.activationCode)) throw invalid();
      const pinHash = await hashPassword(input.pin);

      return this.db.$transaction(async (tx) => {
        if ((await lockGroup(tx, groupId)).archivedAt) throw invalid();
        const consumed = await tx.student.updateMany({
          where: { ...where, status: 'PENDING_ACTIVATION', activationCodeHash: student.activationCodeHash },
          data: { status: 'ACTIVE', pinHash, activationCodeHash: null, activationCodeUsedAt: new Date() },
        });
        if (consumed.count !== 1) throw invalid();
        const principal = this.studentPrincipal(await tx.student.findUniqueOrThrow({ where, include: { grade: { select: { groupId: true } } } }));
        const session = await this.rotate(tx, principal);
        await audit(tx, principal, 'STUDENT_ACTIVATED', { gradeId: principal.gradeId });
        return session;
      });
    }

    if (!await checkPassword(input.pin, student?.status === 'ACTIVE' ? student.pinHash : undefined)) {
      throw invalid();
    }
    return this.db.$transaction(async (tx) => {
      if ((await lockGroup(tx, groupId)).archivedAt) throw invalid();
      await tx.$queryRaw`SELECT id FROM "Student" WHERE id = ${input.studentId}::uuid FOR UPDATE`;
      const current = await tx.student.findFirst({ where, include: { grade: { select: { groupId: true } } } });
      if (current?.status !== 'ACTIVE' || current.pinHash !== student?.pinHash) throw invalid();
      return this.rotate(tx, this.studentPrincipal(current));
    });
  }

  async staffSignIn(input: StaffLogin, ip: string) {
    await this.throttle('staff-ip', ip, 90, 60);
    await this.throttle('staff-login', input.username, 8, 600);
    const where = { username: input.username };
    const staff = await this.db.adminUser.findUnique({ where });
    const invalid = () => new UnauthorizedException('Invalid credentials');
    if (!await checkPassword(input.password, staff?.status === 'ACTIVE' ? staff.passwordHash : undefined)) {
      throw invalid();
    }
    return this.db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "AdminUser" WHERE username = ${input.username} FOR UPDATE`;
      const current = await tx.adminUser.findUnique({ where });
      if (current?.status !== 'ACTIVE' || current.passwordHash !== staff?.passwordHash) throw invalid();
      const member = await tx.workspaceMember.findFirst({ where: { staffId: current.id }, orderBy: { groupId: 'asc' } });
      if (!member) throw invalid();
      return this.rotate(tx, { id: current.id, role: member.role, displayName: current.fullName, groupId: member.groupId });
    });
  }

  async acceptInvite(input: { username: string; setupCode: string; password: string }, ip: string) {
    await this.throttle('setup-ip', ip, 60, 60);
    await this.throttle('setup', input.username, 8, 600);
    const invalid = () => new UnauthorizedException('Invalid invitation or password');
    const tokenHash = digest(input.setupCode);
    const invite = await this.db.workspaceInvite.findUnique({ where: { tokenHash } });
    if (!invite || invite.email !== input.username || invite.expiresAt <= new Date()) throw invalid();
    const account = await this.db.adminUser.findUnique({ where: { username: invite.email } });
    if (account && (account.status !== 'ACTIVE' || !await checkPassword(input.password, account.passwordHash))) throw invalid();
    const passwordHash = account ? undefined : await hashPassword(input.password);
    return this.db.$transaction(async tx => {
      if ((await lockGroup(tx, invite.groupId)).archivedAt) throw invalid();
      const used = await tx.workspaceInvite.deleteMany({
        where: { tokenHash, email: input.username, expiresAt: { gt: new Date() } },
      });
      if (used.count !== 1) throw invalid();
      if (invite.gradeIds.length !== await tx.grade.count({
        where: { id: { in: invite.gradeIds }, groupId: invite.groupId, archivedAt: null, guestOnly: false },
      })) throw invalid();
      const staff = await tx.adminUser.upsert({
        where: { username: invite.email }, update: {},
        create: { username: invite.email, fullName: invite.displayName, groupId: DEFAULT_GROUP_ID, passwordHash },
      });
      if (staff.status !== 'ACTIVE' || staff.passwordHash !== (account?.passwordHash ?? passwordHash)) throw invalid();
      const member = await tx.workspaceMember.upsert({
        where: { groupId_staffId: { groupId: invite.groupId, staffId: staff.id } }, update: {},
        create: { groupId: invite.groupId, staffId: staff.id, role: invite.role },
      });
      if (member.role === 'SERVANT' && invite.gradeIds.length) await tx.servantGrade.createMany({
        data: invite.gradeIds.map(gradeId => ({ gradeId, servantId: staff.id })), skipDuplicates: true,
      });
      const principal = { id: staff.id, role: member.role, displayName: staff.fullName, groupId: invite.groupId };
      await audit(tx, principal, 'WORKSPACE_INVITE_ACCEPTED', {});
      return this.rotate(tx, principal);
    });
  }

  async guestPrincipal(req: Request, quizId: string): Promise<Principal | undefined> {
    const browser = sessionToken(req, guestCookie);
    if (!browser) return;
    const access = await this.db.guestAccess.findUnique({
      where: { competitionId_browserHash: { competitionId: quizId, browserHash: digest(browser) } },
      include: { student: { include: { grade: { select: { groupId: true } } } } },
    });
    if (access?.student.status === 'ACTIVE') return { ...this.studentPrincipal(access.student), guestQuizId: quizId };
  }

  async joinGuest(req: Request, quizId: string, displayName: string) {
    await this.throttle('guest-entry', `${quizId}:${req.ip ?? 'unknown'}`, 120, 60);
    const prior = await this.guestPrincipal(req, quizId);
    const browser = sessionToken(req, guestCookie) ?? randomToken();
    if (prior) return { browser, principal: prior };
    const group = await this.db.competition.findUnique({ where: { id: quizId }, select: { groupId: true } });
    if (!group) throw new ConflictException('Guest entry is unavailable.');
    return this.db.$transaction(async tx => {
      if ((await lockGroup(tx, group.groupId)).archivedAt) throw new ConflictException('Guest entry is unavailable.');
      const quiz = await lockCompetition(tx, quizId, true);
      if (!quiz.guestEntry || effectiveStatus(quiz, await databaseTime(tx)) !== 'ACTIVE') {
        throw new ConflictException('Guest entry is unavailable.');
      }
      const grade = await tx.competitionGrade.findFirstOrThrow({ where: { competitionId: quizId }, select: { gradeId: true } });
      const browserHash = digest(browser);
      const match = await tx.guestAccess.findUnique({
        where: { competitionId_browserHash: { competitionId: quizId, browserHash } },
        include: { student: true },
      });
      if (match && match.student.status !== 'ACTIVE') throw new UnauthorizedException();
      let label = displayName;
      if (!match) {
        const labels = new Set((await tx.student.findMany({ where: { gradeId: grade.gradeId }, select: { displayLabel: true } }))
          .map(row => row.displayLabel));
        for (let suffix = 2; labels.has(label); suffix++) label = `${displayName} (${suffix})`;
      }
      const student = match?.student ?? await tx.student.create({ data: {
        displayLabel: label, fullName: label, gradeId: grade.gradeId, status: 'ACTIVE',
        activationCodeUsedAt: new Date(), pinHash: randomToken(48),
        guest: { create: { competitionId: quizId, browserHash } },
      } });
      return { browser, principal: { ...this.studentPrincipal({ ...student, grade: group }), guestQuizId: quizId } };
    });
  }

  private studentPrincipal(student: { id: string; gradeId: string; fullName: string; grade: { groupId: string } }) {
    return { id: student.id, gradeId: student.gradeId, groupId: student.grade.groupId, displayName: student.fullName, role: 'STUDENT' as const };
  }

  private async rotate(tx: Prisma.TransactionClient, principal: Principal) {
    const now = new Date();
    const expiresAt = new Date(now.getTime() + 8 * 60 * 60 * 1000);
    const token = randomToken();
    const owner = principal.role === 'STUDENT' ? { studentId: principal.id } : { staffId: principal.id };
    await tx.session.updateMany({ where: { ...owner, revokedAt: null }, data: { revokedAt: now } });
    await tx.session.create({ data: { ...owner, expiresAt, tokenHash: digest(token) } });
    return { principal, expiresAt, token };
  }

  async authenticate(token: string | undefined, groupId?: string): Promise<Principal | undefined> {
    if (!token) return;
    const session = await this.db.session.findUnique({
      where: { tokenHash: digest(token), expiresAt: { gt: new Date() }, revokedAt: null },
      select: {
        student: { select: { id: true, fullName: true, status: true, gradeId: true, grade: { select: { groupId: true } } } },
        staff: { select: { id: true, fullName: true, status: true, role: true, groupId: true } },
      },
    });
    if (session?.student?.status === 'ACTIVE') return this.studentPrincipal(session.student);
    if (session?.staff?.status === 'ACTIVE') {
      const member = await this.db.workspaceMember.findFirst({ where: { staffId: session.staff.id, groupId }, orderBy: { groupId: 'asc' } });
      if (member) return { id: session.staff.id, role: member.role, displayName: session.staff.fullName, groupId: member.groupId };
    }
  }

  async logout(token: string | undefined) {
    if (!token) return;
    await this.db.session.updateMany({ where: { tokenHash: digest(token), revokedAt: null }, data: { revokedAt: new Date() } });
  }

  async rosterAllowed(req: Request, groupId: string, invite?: string) {
    if (invite && await this.db.competitionGroup.count({ where: { id: groupId, rosterKey: invite, archivedAt: null } })) return true;
    const actor = await this.authenticate(sessionToken(req), groupId);
    return actor?.groupId === groupId && actor.role !== 'SERVANT';
  }

  async grades(req: Request, groupId = DEFAULT_GROUP_ID, invite?: string) {
    await this.throttle('roster', req.ip ?? 'unknown', 240, 60);
    if (!await this.rosterAllowed(req, groupId, invite)) return [];
    return this.db.grade.findMany({
      where: { groupId, guestOnly: false, archivedAt: null, group: { archivedAt: null } },
      select: { id: true, name: true }, orderBy: { name: 'asc' },
    });
  }

  async workspaceAppearance(req: Request, groupId?: string, invite?: string) {
    if (!groupId) return {};
    const actor = await this.authenticate(sessionToken(req), groupId);
    if (actor?.groupId !== groupId && !await this.rosterAllowed(req, groupId, invite)) return {};
    return await this.db.competitionGroup.findUnique({ where: { id: groupId }, select: { season: true } }) ?? {};
  }

  async competitionEntry(id: string, req: Request, invite?: string) {
    const competition = await this.db.competition.findFirst({
      where: { id, status: { not: 'DRAFT' } }, select: { groupId: true, guestEntry: true, group: { select: { season: true, archivedAt: true } } },
    });
    if (!competition) return { groupId: null, guestEntry: false };
    const appearance = competition.guestEntry && !competition.group.archivedAt
      ? { season: competition.group.season }
      : await this.workspaceAppearance(req, competition.groupId, invite);
    return { groupId: competition.groupId, guestEntry: competition.guestEntry, ...appearance };
  }

  async roster(gradeId: string, req: Request, groupId = DEFAULT_GROUP_ID, invite?: string) {
    await this.throttle('roster', req.ip ?? 'unknown', 240, 60);
    if (!await this.rosterAllowed(req, groupId, invite)) return [];
    return this.db.student.findMany({
      where: { gradeId, grade: { groupId, guestOnly: false, archivedAt: null, group: { archivedAt: null } }, status: { not: 'SUSPENDED' } },
      select: { id: true, displayLabel: true },
      orderBy: { displayLabel: 'asc' },
    });
  }
}
