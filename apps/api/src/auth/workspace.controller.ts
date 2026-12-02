import { Controller, Delete, Get, HttpCode, Patch, Post } from '@nestjs/common';
import { z } from 'zod';
import { body, bodyDocs, param } from '../system/input';
import { Actor, Roles } from './principal';
import type { StaffPrincipal } from './principal';
import { WorkspaceService } from './workspace.service';

const appearance = z.strictObject({ season: z.enum(["autumn", "spring", "summer", "winter"]) });
const assignment = z.strictObject({ role: z.enum(['SUPER_ADMIN', 'SERVANT']), gradeIds: z.array(z.uuid()).max(50) });
const invite = assignment.extend({
  email: z.email().trim().toLowerCase(),
  displayName: z.string().trim().min(1).max(150),
});

@Controller('admin')
@Roles('SUPER_ADMIN')
export class WorkspaceController {
  constructor(private readonly workspaces: WorkspaceService) {}

  @Get('groups')
  @Roles('SUPER_ADMIN', 'SERVANT')
  groups(@Actor() actor: StaffPrincipal) {
    return this.workspaces.groups(actor);
  }

  @Patch('appearance')
  @bodyDocs(appearance)
  changeAppearance(@Actor() actor: StaffPrincipal, @body(appearance) input: z.infer<typeof appearance>) {
    return this.workspaces.changeAppearance(actor, input.season);
  }

  @Get('members')
  members(@Actor() actor: StaffPrincipal) {
    return this.workspaces.members(actor);
  }

  @Post('members/invite')
  @bodyDocs(invite)
  invite(@Actor() actor: StaffPrincipal, @body(invite) input: z.infer<typeof invite>) {
    return this.workspaces.invite(actor, input);
  }

  @Patch('members/:id')
  @bodyDocs(assignment)
  update(@Actor() actor: StaffPrincipal, @param('id') id: string, @body(assignment) input: z.infer<typeof assignment>) {
    return this.workspaces.changeMember(actor, id, input);
  }

  @Delete('members/:id')
  @HttpCode(204)
  remove(@Actor() actor: StaffPrincipal, @param('id') id: string) {
    return this.workspaces.changeMember(actor, id);
  }
}
