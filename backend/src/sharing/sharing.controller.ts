import { Body, Controller, Delete, Get, HttpCode, Param, Post } from '@nestjs/common';
import { CurrentUser } from '@nestjs/authentication';
import type { AuthUser } from '../users/users.repository.js';
import { SharingService } from './sharing.service.js';

@Controller('resumes/:resumeId/share-links')
export class SharingController {
  constructor(private readonly sharing: SharingService) {}

  @Post()
  create(
    @CurrentUser() user: AuthUser,
    @Param('resumeId') resumeId: string,
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    @Body() body: any,
  ) {
    return this.sharing.createLink(user.id, resumeId, body);
  }

  @Get()
  list(@CurrentUser() user: AuthUser, @Param('resumeId') resumeId: string) {
    return this.sharing.listLinks(user.id, resumeId);
  }

  @Delete(':linkId')
  @HttpCode(204)
  async revoke(@CurrentUser() user: AuthUser, @Param('linkId') linkId: string) {
    await this.sharing.revokeLink(user.id, linkId);
  }
}
