import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { Repository } from 'typeorm';
import { ApiException } from '../common/filters/api-exception.filter.js';
import { ResumeRevision, TailoredResume } from '../resumes/entities.js';
import { User } from '../users/user.entity.js';
import type { CreateShareLinkDto } from './dto/create-share-link.dto.js';
import { ShareLink, ShareView } from './share-link.entity.js';
import { generateShareToken } from './share-token.util.js';

export interface ShareLinkSummary {
  id: string;
  token: string;
  url: string;
  hideContact: boolean;
  hasPassword: boolean;
  expiresAt: Date | null;
  revokedAt: Date | null;
  viewCount: number;
  views: number;
  createdAt: Date;
}

@Injectable()
export class SharingService {
  constructor(
    @InjectRepository(ShareLink) private readonly links: Repository<ShareLink>,
    @InjectRepository(ShareView) private readonly views: Repository<ShareView>,
    @InjectRepository(TailoredResume) private readonly resumes: Repository<TailoredResume>,
    @InjectRepository(ResumeRevision) private readonly revisions: Repository<ResumeRevision>,
    @InjectRepository(User) private readonly users: Repository<User>,
  ) {}

  async createLink(userId: string, resumeId: string, dto: CreateShareLinkDto) {
    const resume = await this.resumes.findOne({ where: { id: resumeId } });
    if (!resume) throw new ApiException(404, 'NOT_FOUND', 'Resume not found');

    const days = Math.min(dto.expiresInDays ?? 7, 30);
    const token = generateShareToken();
    const shareLink = this.links.create({
      userId: resume.userId,
      tailoredResumeId: resume.id,
      token,
      password: dto.password ?? null,
      hideContact: dto.hideContact ?? false,
      expiresAt: new Date(Date.now() + days * 24 * 60 * 1000),
      revokedAt: null,
      viewCount: 0,
    });
    const saved = await this.links.save(shareLink);
    return { ...saved, url: `http://localhost:3000/share/${token}` };
  }

  async listLinks(userId: string, resumeId: string): Promise<ShareLinkSummary[]> {
    const rows = await this.links.find({
      where: { userId, tailoredResumeId: resumeId },
      order: { createdAt: 'DESC' },
    });
    const result: ShareLinkSummary[] = [];
    for (const link of rows) {
      const views = await this.views.count({ where: { shareLinkId: link.id } });
      result.push({
        id: link.id,
        token: link.token,
        url: `http://localhost:3000/share/${link.token}`,
        hideContact: link.hideContact,
        hasPassword: link.password !== null,
        expiresAt: link.expiresAt,
        revokedAt: link.revokedAt,
        viewCount: link.viewCount,
        views,
        createdAt: link.createdAt,
      });
    }
    return result;
  }

  async revokeLink(userId: string, linkId: string): Promise<void> {
    const sl = await this.links.findOne({ where: { id: linkId } });
    if (!sl) throw new ApiException(404, 'NOT_FOUND', 'Share link not found');
    sl.revokedAt = new Date();
    await this.links.save(sl);
  }

  findByToken(token: string): Promise<ShareLink | null> {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    return this.links.findOne({ where: { token, revokedAt: null as any } });
  }

  findResume(id: string): Promise<TailoredResume | null> {
    return this.resumes.findOne({ where: { id } });
  }

  findOwner(id: string): Promise<User | null> {
    return this.users.findOne({ where: { id } });
  }

  async findLatestRevision(tailoredResumeId: string): Promise<ResumeRevision | null> {
    const all = await this.revisions.find({ where: { tailoredResumeId } });
    if (!all.length) return null;
    return all.reduce((a, b) => (b.revisionNumber > a.revisionNumber ? b : a));
  }

  saveLink(link: ShareLink): Promise<ShareLink> {
    return this.links.save(link);
  }

  async recordView(shareLinkId: string, ip: string | null): Promise<void> {
    await this.views.save(this.views.create({ shareLinkId, ip }));
  }
}
