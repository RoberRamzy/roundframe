import 'reflect-metadata';
import { strict as assert } from 'node:assert';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import type { INestApplication } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import { createApp } from '../src/bootstrap';
import { issueWorkspaceInvite } from '../src/auth/workspace.service';
import { shuffle } from '../src/competition/attempt.service';
import { digest } from '../src/auth/credentials';

const databaseUrl = process.env.TEST_DATABASE_URL;
const origin = 'http://localhost:3000';
const password = 'Synthetic organizer password';

test('shuffle keeps the original question order intact', () => {
  const values = [1, 2, 3];
  assert.deepEqual(shuffle(values, () => 0), [2, 3, 1]);
  assert.deepEqual(values, [1, 2, 3]);
});

test('workspace isolation, invited roster and guest quizzes preserve separate standings', { skip: !databaseUrl }, async () => {
  const schema = 'rf_test_' + randomUUID().replaceAll('-', '');
  const database = new URL(databaseUrl!);
  database.searchParams.set('schema', schema);
  process.env.DATABASE_URL = database.href;
  process.env.PUBLIC_ORIGIN = origin;
  process.env.NODE_ENV = 'test';
  execFileSync(process.execPath, ['node_modules/prisma/build/index.js', 'migrate', 'deploy'], { stdio: 'pipe' });
  const db = new PrismaClient();
  let app: INestApplication | undefined;
  try {
    app = await createApp();
    await app.listen(0, '127.0.0.1');
    const base = await app.getUrl();
    const request = (path: string, cookie = '', data?: unknown, method?: string, workspace?: string, guestQuiz?: string) => {
      const headers = new Headers({ Origin: origin, Cookie: cookie });
      if (workspace) headers.set('x-competition-group', workspace);
      if (guestQuiz) headers.set('x-roundframe-guest', guestQuiz);
      if (data !== undefined) headers.set('content-type', 'application/json');
      return fetch(base + '/api' + path, { headers, method: method ?? (data === undefined ? 'GET' : 'POST'),
        body: data === undefined ? undefined : JSON.stringify(data) });
    };
    function cookie(response: Response) {
      assert.ok(response.ok, 'Unexpected authentication status ' + response.status);
      const value = response.headers.get('set-cookie');
      assert.ok(value);
      return value.split(';')[0];
    }
    async function ok<T = Record<string, unknown>>(promise: Promise<Response>): Promise<T> {
      const response = await promise;
      const data = await response.json();
      assert.ok(response.ok, `${response.status}: ${JSON.stringify(data)}`);
      return data as T;
    }
    const alpha = await db.competitionGroup.create({ data: { name: 'Alpha workspace' } });
    const beta = await db.competitionGroup.create({ data: { name: 'Beta workspace' } });
    const email = 'owner@example.test';
    const ownerInvite = (id: string, email: string) => db.$transaction(tx => issueWorkspaceInvite(tx, id, {
      email, displayName: 'Owner', role: 'SUPER_ADMIN', gradeIds: [],
    }));
    const alphaInvite = await ownerInvite(alpha.id, email);
    const claim = (username: string, setupCode: string) => request('/auth/staff-setup', '', { username, setupCode, password });
    let owner = cookie(await claim(email, alphaInvite.token));
    assert.equal((await claim(email, alphaInvite.token)).status, 401);
    const betaInvite = await ownerInvite(beta.id, 'beta@example.test');
    const betaOwner = cookie(await claim('beta@example.test', betaInvite.token));
    assert.ok([401, 403].includes((await request('/admin/grades', owner, undefined, undefined, beta.id)).status));
    assert.equal((await request('/admin/grades', betaOwner, undefined, undefined, alpha.id)).ok, false);
    const cohort = await ok<{ id: string }>(request('/admin/grades', owner, { name: 'Alpha cohort' }));
    const forbiddenGrade = await ok<{ id: string }>(request('/admin/grades', owner, { name: 'Another Alpha cohort' }));
    const bravoGrade = await ok<{ id: string }>(request('/admin/grades', betaOwner, { name: 'Beta cohort' }));
    const invitation = await ok<{ token: string }>(request('/admin/members/invite', owner, {
      email: 'organizer@example.test', displayName: 'Organizer', role: 'SERVANT', gradeIds: [cohort.id],
    }));
    const organizer = cookie(await claim('organizer@example.test', invitation.token));
    const appearance = '/admin/appearance';
    assert.equal((await request(appearance, organizer, { season: 'winter' }, 'PATCH')).status, 403);
    assert.equal((await request(appearance, owner, { season: 'winter' }, 'PATCH', beta.id)).ok, false);
    assert.equal((await request(appearance, owner, { season: 'holiday' }, 'PATCH')).status, 400);
    assert.deepEqual(await ok(request(appearance, owner, { season: 'winter' }, 'PATCH')), { season: 'winter' });
    assert.deepEqual(await ok(request(appearance, betaOwner, { season: 'spring' }, 'PATCH')), { season: 'spring' });
    assert.equal(await db.auditLog.count({ where: { eventType: 'WORKSPACE_APPEARANCE_CHANGED' } }), 2);
    const entryAppearance = '/auth/workspace-appearance?groupId=' + alpha.id;
    assert.deepEqual(await ok(request(entryAppearance)), {});
    assert.deepEqual(await ok(request(entryAppearance + '&invite=' + beta.rosterKey)), {});
    assert.deepEqual(await ok(request(entryAppearance + '&invite=' + alpha.rosterKey)), { season: 'winter' });

    assert.equal((await ok<{ id: string }[]>(request('/admin/grades', organizer))).length, 1);
    assert.equal((await request('/admin/students?gradeId=' + forbiddenGrade.id, organizer)).status, 403);
    assert.equal((await request('/admin/students?gradeId=' + bravoGrade.id, owner)).status, 403);
    assert.deepEqual(await ok(request('/auth/grades?groupId=' + beta.id, owner)), []);
    assert.deepEqual(await ok(request('/auth/grades/' + cohort.id + '/students?groupId=' + alpha.id)), []);

    const secondMembership = await ownerInvite(beta.id, email);
    owner = cookie(await claim(email, secondMembership.token));
    const scoped = (path: string, data?: unknown, method?: string) => request(path, owner, data, method, alpha.id);
    assert.equal(await db.adminUser.count({ where: { username: email } }), 1);
    assert.deepEqual(new Set((await ok<{ id: string }[]>(scoped('/admin/groups'))).map(group => group.id)), new Set([alpha.id, beta.id]));
    const participant = await ok<{ id: string }>(scoped('/admin/students', {
      gradeId: cohort.id, fullName: 'Private Full Name', displayLabel: 'Comet',
    }));
    const activationCode = 'synthetic-test-activation';
    await db.student.update({ where: { id: participant.id }, data: { activationCodeHash: digest(activationCode) } });
    const payload = { groupId: alpha.id, gradeId: cohort.id, studentId: participant.id, pin: '012345' };
    assert.equal((await request('/auth/activate', '', { ...payload, activationCode })).status, 401);
    cookie(await request('/auth/activate', '', { ...payload, invite: alpha.rosterKey, activationCode }));
    const rosterSession = cookie(await request('/auth/login', '', { ...payload, invite: alpha.rosterKey }));
    const cases = [false, true];
    for (const guestEntry of cases) {
      const items = ['Mercury', 'Venus'].map(text => ({ id: randomUUID(), text }));
      const questionId = randomUUID();
      const quiz = await ok<{ id: string }>(scoped('/admin/competitions', {
        title: guestEntry ? 'Guest knowledge quiz' : 'Roster knowledge quiz',
        instructions: 'Select one answer', guestEntry, gradeIds: guestEntry ? [] : [cohort.id],
        opensAt: new Date(Date.now() - 60000).toISOString(), closesAt: new Date(Date.now() + 600000).toISOString(),
        durationMinutes: 5, questions: [{ id: questionId, text: 'Closest planet to the Sun?', points: 5, type: 'MCQ',
          difficulty: 'EASY', sortingMode: 'PARTIAL', items, correctOrder: [items[0].id] }],
      }));
      const adminPath = '/admin/competitions/' + quiz.id;
      const entry = '/competitions/' + quiz.id + '/start';
      assert.equal((await request('/leaderboards/' + quiz.id)).status, 404);
      assert.deepEqual(await ok(request('/leaderboards/' + quiz.id + '/appearance')), {});
      assert.equal((await ok<{ season?: string }>(request('/auth/competition-entry/' + quiz.id))).season, undefined);
      assert.equal((await request(adminPath, betaOwner)).status, 404);
      assert.equal((await request(adminPath + '/results/export?format=csv', betaOwner)).status, 404);
      await ok(scoped(adminPath + '/activate', {}));
      assert.equal((await ok<{ season?: string }>(request('/auth/competition-entry/' + quiz.id))).season, guestEntry ? 'winter' : undefined);
      if (!guestEntry) assert.equal((await ok<{ season?: string }>(request('/auth/competition-entry/' + quiz.id + '?invite=' + alpha.rosterKey))).season, 'winter');
      assert.equal((await scoped(adminPath, { guestEntry: !guestEntry }, 'PATCH')).status, 409);
      const guestQuiz = guestEntry ? quiz.id : undefined;
      let session = rosterSession;
      if (guestEntry) {
        assert.equal((await request(entry, rosterSession, {})).status, 404);
        session = cookie(await request('/auth/guest/' + quiz.id, '', { displayName: 'Guest comet' }));
        const duplicate = await ok<{ displayName: string }>(request('/auth/guest/' + quiz.id, '', { displayName: 'Guest comet' }));
        assert.equal(duplicate.displayName, 'Guest comet (2)');
        assert.equal((await request('/student/competitions/' + randomUUID(), session, undefined, undefined, undefined, guestQuiz)).status, 404);
      } else {
        assert.equal((await request('/auth/guest/' + quiz.id, '', { displayName: 'Blocked' })).status, 409);
      }
      const quizRequest = (path: string, values?: unknown) => request(path, session, values, undefined, undefined, guestQuiz);
      const attempt = await ok<{ id: string; expiresAt: string }>(quizRequest(entry, {}));
      await ok(quizRequest('/attempts/' + attempt.id + '/answers', { questionId, itemIds: [items[0].id], revision: 1, advance: false }));
      const resumed = await ok<{ savedAnswer: string[]; expiresAt: string }>(quizRequest('/student/attempts/' + attempt.id));
      assert.deepEqual(resumed.savedAnswer, [items[0].id]);
      assert.equal(resumed.expiresAt, attempt.expiresAt);
      await ok(quizRequest('/attempts/' + attempt.id + '/submit', {}));
      const board = await ok<{ revision: string }>(scoped(adminPath + '/leaderboard', { scopes: ['overall'], tiePolicy: 'SCORE_THEN_TIME' }, 'PUT'));
      await ok(scoped(adminPath + '/leaderboard/publish', { revision: board.revision }));
      assert.deepEqual(await ok(request('/leaderboards/' + quiz.id + '/appearance')), { season: 'winter' });
      const publication = await ok<{ boards: { rows: { name: string; score: number }[] }[] }>(request('/leaderboards/' + quiz.id));
      assert.equal(publication.boards[0].rows[0].name, guestEntry ? 'Guest comet' : 'Comet');
      assert.equal(publication.boards[0].rows[0].score, 5);
      await ok(scoped(adminPath + '/close', {}));
      await ok(scoped(adminPath + '/publish', {}));
      await ok(scoped(`/admin/attempts/${attempt.id}/leaderboard-exclusion`, { excluded: true, reason: 'Test audit' }, 'PUT'));
      const excluded = await ok<{ boards: { rows: unknown[] }[] }>(request('/leaderboards/' + quiz.id));
      assert.equal(excluded.boards[0].rows.length, 0);
      await ok(scoped(adminPath + '/reopen', { closesAt: new Date(Date.now() + 60000).toISOString(), reason: 'Late entrants' }));
      const replacement = await ok<{ id: string }>(scoped('/admin/attempts/' + attempt.id + '/authorize-replacement', { reason: 'Test rerun' }));
      assert.notEqual(replacement.id, attempt.id);
      await ok(quizRequest(entry, {}));
      await ok(quizRequest('/attempts/' + replacement.id + '/answers', { questionId, itemIds: [items[0].id], revision: 1, advance: true }));
      await ok(quizRequest('/attempts/' + replacement.id + '/submit', {}));
    }
    await ok(scoped('/admin/leaderboards/all', { published: true }, 'PUT'));
    assert.deepEqual(await ok(request('/leaderboards/all/' + alpha.id + '/visibility')), { published: true, season: 'winter' });
    assert.deepEqual(await ok(request('/leaderboards/all/' + beta.id + '/visibility')), { published: false });
    const cumulative = await ok<{ boards: { rows: { name: string; score: number }[] }[] }>(request('/leaderboards/all/' + alpha.id));
    assert.deepEqual(cumulative.boards[0].rows.map(row => [row.name, row.score]), [['Comet', 5]]);
  } finally {
    await app?.close();
    await db.$executeRawUnsafe(`DROP SCHEMA "${schema}" CASCADE`);
    await db.$disconnect();
  }
});
