import { CanActivate, ExecutionContext, ForbiddenException, Injectable, Module, UnauthorizedException } from '@nestjs/common';
import { APP_GUARD, Reflector } from '@nestjs/core';
import { WorkspaceController } from './workspace.controller';
import { WorkspaceService } from './workspace.service';
import { AuthController } from './auth.controller';
import { AuthService, sessionToken } from './auth.service';
import { groupOf, PUBLIC, ROLES } from './principal';
import { z } from 'zod';
import type { AuthRequest, Principal } from './principal';

@Injectable()
class SessionGuard implements CanActivate {
  constructor(private readonly auth: AuthService, private readonly reflector: Reflector) {}

  async canActivate(context: ExecutionContext) {
    const targets = [context.getHandler(), context.getClass()];
    if (this.reflector.getAllAndOverride<boolean>(PUBLIC, targets)) return true;
    const req = context.switchToHttp().getRequest<AuthRequest>();
    const requested = req.get('x-competition-group');
    const guestQuiz = req.get('x-roundframe-guest');
    if ((requested && !z.uuid().safeParse(requested).success) || (guestQuiz && !z.uuid().safeParse(guestQuiz).success)) {
      throw new ForbiddenException();
    }
    const principal = guestQuiz
      ? await this.auth.guestPrincipal(req, guestQuiz)
      : await this.auth.authenticate(sessionToken(req), requested);
    if (!principal) throw new UnauthorizedException();
    const roles = this.reflector.getAllAndOverride<Principal['role'][]>(ROLES, targets);
    if (roles && !roles.includes(principal.role)) throw new ForbiddenException();
    if (requested && requested !== groupOf(principal)) throw new ForbiddenException();
    req.principal = principal;
    return true;
  }
}

@Module({
  controllers: [AuthController, WorkspaceController],
  providers: [AuthService, WorkspaceService, { provide: APP_GUARD, useClass: SessionGuard }],
})
export class AuthModule {}
