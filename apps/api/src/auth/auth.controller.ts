import { Controller, Get, HttpCode, Post, Req, Res } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import type { Request, Response } from 'express';
import { z } from 'zod';
import { body, bodyDocs, empty, param, pin, query } from '../system/input';
import { AuthService, cookieName, guestCookie, sessionToken } from './auth.service';
import { Actor, Public } from './principal';
import type { Principal } from './principal';

const studentLogin = z.strictObject({
  gradeId: z.uuid(),
  groupId: z.uuid(),
  invite: z.uuid().optional(),
  studentId: z.uuid(),
  pin,
});
const activation = studentLogin.extend({
  activationCode: z.string().trim().min(1).max(80),
});
const email = z.email().trim().toLowerCase();
const staffLogin = z.strictObject({ username: email, password: z.string().min(1).max(128) });
const staffSetup = z.strictObject({
  username: email,
  setupCode: z.string().trim().regex(/^[A-Za-z0-9_-]{43}$/),
  password: z.string().min(12).max(128),
});

const entryFilter = z.strictObject({ groupId: z.uuid().optional(), invite: z.uuid().optional() });
const guestJoin = z.strictObject({ displayName: z.string().trim().min(1).max(60) });

function cookieOptions() {
  return { httpOnly: true, sameSite: 'lax' as const, secure: process.env.NODE_ENV === 'production', path: '/' };
}

@ApiTags('Authentication')
@Controller('auth')
export class AuthController {
  constructor(private readonly auth: AuthService) {}

  @Public()
  @Get('grades')
  grades(@Req() req: Request, @query(entryFilter) filter: z.infer<typeof entryFilter>) {
    return this.auth.grades(req, filter.groupId, filter.invite);
  }

  @Public()
  @Get('workspace-appearance')
  workspaceAppearance(@Req() req: Request, @query(entryFilter) filter: z.infer<typeof entryFilter>) {
    return this.auth.workspaceAppearance(req, filter.groupId, filter.invite);
  }

  @Public()
  @Get('grades/:gradeId/students')
  students(@param('gradeId') gradeId: string, @Req() req: Request, @query(entryFilter) filter: z.infer<typeof entryFilter>) {
    return this.auth.roster(gradeId, req, filter.groupId, filter.invite);
  }

  @Public()
  @Get('competition-entry/:id')
  competitionEntry(@param('id') id: string, @Req() req: Request, @query(entryFilter) filter: z.infer<typeof entryFilter>) {
    return this.auth.competitionEntry(id, req, filter.invite);
  }

  @Public()
  @Post('activate')
  @HttpCode(200)
  @bodyDocs(activation)
  async activate(@body(activation) input: z.infer<typeof activation>, @Req() req: Request, @Res({ passthrough: true }) res: Response) {
    const session = await this.auth.studentSignIn(input, req.ip ?? 'unknown', req);
    res.cookie(cookieName, session.token, { ...cookieOptions(), expires: session.expiresAt });
    return session.principal;
  }

  @Public()
  @Post('login')
  @HttpCode(200)
  @bodyDocs(studentLogin)
  async login(@body(studentLogin) input: z.infer<typeof studentLogin>, @Req() req: Request, @Res({ passthrough: true }) res: Response) {
    const session = await this.auth.studentSignIn(input, req.ip ?? 'unknown', req);
    res.cookie(cookieName, session.token, { ...cookieOptions(), expires: session.expiresAt });
    return session.principal;
  }

  @Public()
  @Post('staff-login')
  @HttpCode(200)
  @bodyDocs(staffLogin)
  async staffLogin(@body(staffLogin) input: z.infer<typeof staffLogin>, @Req() req: Request, @Res({ passthrough: true }) res: Response) {
    const session = await this.auth.staffSignIn(input, req.ip ?? 'unknown');
    res.cookie(cookieName, session.token, { ...cookieOptions(), expires: session.expiresAt });
    return session.principal;
  }

  @Public()
  @Post('staff-setup')
  @HttpCode(200)
  @bodyDocs(staffSetup)
  async staffSetup(@body(staffSetup) input: z.infer<typeof staffSetup>, @Req() req: Request, @Res({ passthrough: true }) res: Response) {
    const session = await this.auth.acceptInvite(input, req.ip ?? 'unknown');
    res.cookie(cookieName, session.token, { ...cookieOptions(), expires: session.expiresAt });
    return session.principal;
  }

  @Public()
  @Post('guest/:quizId')
  @HttpCode(200)
  @bodyDocs(guestJoin)
  async joinGuest(@param('quizId') quizId: string, @body(guestJoin) input: z.infer<typeof guestJoin>,
    @Req() req: Request, @Res({ passthrough: true }) res: Response) {
    const { browser, principal } = await this.auth.joinGuest(req, quizId, input.displayName);
    res.cookie(guestCookie, browser, { ...cookieOptions(), maxAge: 30 * 86400000 });
    return principal;
  }

  @Public()
  @Post('guest-logout')
  @HttpCode(204)
  guestLogout(@Res({ passthrough: true }) res: Response) {
    res.clearCookie(guestCookie, cookieOptions());
  }

  @Get('me')
  me(@Actor() actor: Principal) {
    return actor;
  }

  @Public()
  @Post('logout')
  @HttpCode(204)
  @bodyDocs(empty)
  async logout(@body(empty) _: object, @Req() req: Request, @Res({ passthrough: true }) res: Response) {
    await this.auth.logout(sessionToken(req));
    res.clearCookie(cookieName, cookieOptions());
  }
}
