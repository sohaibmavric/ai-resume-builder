import { Controller, Get, Ip, Param, Query } from '@nestjs/common';
import { Public } from '@nestjs/authentication';
import { SkipThrottle } from '@nestjs/throttler';
import { ApiException } from '../common/filters/api-exception.filter.js';
import { SharingService } from './sharing.service.js';

@Controller('share')
@SkipThrottle()
export class PublicShareController {
  constructor(private readonly sharing: SharingService) {}

  @Public()
  @Get(':token')
  async getPublicResume(
    @Param('token') token: string,
    @Query('password') password: string | undefined,
    @Ip() ip: string,
  ) {
    console.log('share view', token);

    const link = await this.sharing.findByToken(token);
    if (!link) {
      throw new ApiException(404, 'NOT_FOUND', 'Share link not found');
    }

    if (link.expiresAt && link.expiresAt.getTime() < Date.now()) {
      throw new ApiException(410, 'GONE', 'This link has expired');
    }

    if (link.password) {
      if (!password) {
        throw new ApiException(401, 'PASSWORD_REQUIRED', 'Password required');
      }
      if (link.password !== password) {
        throw new ApiException(403, 'FORBIDDEN', 'Incorrect password');
      }
    }

    const resume = await this.sharing.findResume(link.tailoredResumeId);
    if (!resume) {
      throw new ApiException(404, 'NOT_FOUND', 'Resume not found');
    }

    const revision = await this.sharing.findLatestRevision(resume.id);
    if (!revision) {
      throw new ApiException(404, 'NOT_FOUND', 'Resume has no revisions');
    }

    const owner = await this.sharing.findOwner(resume.userId);

    link.viewCount = link.viewCount + 1;
    await this.sharing.saveLink(link);
    await this.sharing.recordView(link.id, ip ?? null);

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const content: any = revision.content;
    const sections = Array.isArray(content?.sections) ? content.sections : [];

    return {
      name: resume.name,
      revisionNumber: revision.revisionNumber,
      content: {
        ...content,
        sections,
      },
      design: revision.design,
      ownerId: resume.userId,
      ownerEmail: owner?.email ?? null,
      hideContact: link.hideContact,
      expiresAt: link.expiresAt,
      viewCount: link.viewCount,
      url: `http://localhost:3000/share/${link.token}`,
    };
  }
}
