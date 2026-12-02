import { PrismaClient } from '@prisma/client';
import { z } from 'zod';
import { issueWorkspaceInvite } from '../src/auth/workspace.service';

const db = new PrismaClient();

async function provision() {
  const name = z.string().trim().min(1).max(150).parse(process.env.WORKSPACE_NAME);
  const email = z.email().trim().toLowerCase().parse(process.env.OWNER_EMAIL);
  const displayName = z.string().trim().min(1).max(150).parse(process.env.OWNER_DISPLAY_NAME || 'Workspace owner');
  const origin = new URL(process.env.PUBLIC_ORIGIN ?? 'http://localhost:3000');
  const { group, invite } = await db.$transaction(async tx => {
    const group = await tx.competitionGroup.create({ data: { name } });
    const invite = await issueWorkspaceInvite(tx, group.id, { email, displayName, role: 'SUPER_ADMIN', gradeIds: [] });
    return { group, invite };
  });
  const link = new URL('/staff', origin);
  link.searchParams.set('setup', invite.token);
  console.log(JSON.stringify({ workspaceId: group.id, setupLink: link.href, expiresAt: invite.expiresAt }));
}

provision().catch(() => {
  process.stderr.write('Provisioning failed. Check the database, workspace name, and owner email.\n');
  process.exitCode = 1;
}).finally(() => db.$disconnect());
