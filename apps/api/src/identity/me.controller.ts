import { Controller, Get, Req } from '@nestjs/common';
import { SkipTenant } from '../common/decorators/skip-tenant.decorator.js';
import type { AuthenticatedRequest } from '../common/interfaces/authenticated-request.interface.js';
import { IdentityService } from './identity.service.js';

@Controller('me')
@SkipTenant('identity')
export class MeController {
  constructor(private readonly identityService: IdentityService) {}

  @Get()
  async getMe(@Req() request: AuthenticatedRequest) {
    const user = request.user!;
    const memberships = await this.identityService.listMemberships(user.id);
    return {
      user,
      memberships
    };
  }
}
