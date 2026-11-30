import { Injectable, NotFoundException } from '@nestjs/common';
import { DataSource, type EntityManager } from 'typeorm';
import { ApiException } from '../common/filters/api-exception.filter.js';
import { normalizeTerm, normalizeText } from '../matching/normalizer.js';
import { Certification, Skill } from '../profile/entities/sections.entity.js';
import type { Profile } from '../profile/entities/profile.entity.js';
import {
  certificationInputSchema,
  skillInputSchema,
} from '../profile/profile.schemas.js';
import { ProfileService } from '../profile/profile.service.js';
import { ProfileWriter } from '../profile/profile.writer.js';
import {
  addBulletPayload,
  addCertificationPayload,
  addSkillPayload,
  removeSkillPayload,
} from './assistant.schemas.js';
import { ProfileChangeProposal } from './entities.js';

/** Why an approved proposal could not be applied; the proposal is marked failed with this code. */
export class ProposalFailure extends Error {
  constructor(readonly code: 'ALREADY_EXISTS' | 'STALE' | 'INVALID') {
    super(code);
  }
}

/**
 * Applies an approved proposal through the same ProfileWriter as the profile API, inside the profile's locked
 * transaction (FR-021, Constitution VII). Nothing is written unless the user approved this exact proposal.
 */
@Injectable()
export class ProposalApplier {
  constructor(
    private readonly profiles: ProfileService,
    private readonly writer: ProfileWriter,
    private readonly dataSource: DataSource,
  ) {}

  /** Returns the final status. Throws 409 when the proposal was already decided. */
  async approve(
    userId: string,
    proposalId: string,
    editedText?: string,
  ): Promise<'applied' | 'failed'> {
    try {
      await this.profiles.write(userId, undefined, async (manager, profile) => {
        const proposal = await this.claim(
          manager,
          userId,
          proposalId,
          'applied',
        );
        await this.apply(manager, profile, proposal, editedText);
      });
      return 'applied';
    } catch (error) {
      const code = this.failureCode(error);
      if (!code) throw error;
      // The change rolled back with the transaction; record why, if the proposal is still pending.
      const result = await this.dataSource.manager.update(
        ProfileChangeProposal,
        { id: proposalId, userId, status: 'pending' },
        { status: 'failed', errorCode: code, decidedAt: new Date() },
      );
      if (!result.affected) throw error;
      return 'failed';
    }
  }

  async reject(
    manager: EntityManager,
    userId: string,
    proposalId: string,
  ): Promise<void> {
    await this.claim(manager, userId, proposalId, 'rejected');
  }

  /** Atomically moves a pending proposal to its decided state; a second decision gets 409. */
  private async claim(
    manager: EntityManager,
    userId: string,
    proposalId: string,
    status: 'applied' | 'rejected',
  ): Promise<ProfileChangeProposal> {
    const proposal = await manager.findOne(ProfileChangeProposal, {
      where: { id: proposalId, userId },
      lock: { mode: 'pessimistic_write' },
    });
    if (!proposal)
      throw new ApiException(404, 'NOT_FOUND', 'Proposal not found');
    if (proposal.status !== 'pending')
      throw new ApiException(
        409,
        'PROPOSAL_DECIDED',
        `This change was already ${proposal.status}.`,
      );
    await manager.update(
      ProfileChangeProposal,
      { id: proposal.id },
      { status, decidedAt: new Date(), errorCode: null },
    );
    return proposal;
  }

  private async apply(
    manager: EntityManager,
    profile: Profile,
    proposal: ProfileChangeProposal,
    editedText?: string,
  ): Promise<void> {
    switch (proposal.type) {
      case 'add_skill': {
        const p = this.parse(addSkillPayload, proposal.payload);
        const existing = await manager.findBy(Skill, { profileId: profile.id });
        if (
          existing.some((s) => normalizeTerm(s.name) === normalizeTerm(p.name))
        )
          throw new ProposalFailure('ALREADY_EXISTS');
        await this.writer.create(
          manager,
          profile.id,
          'skills',
          skillInputSchema.parse({ name: p.name, category: p.category }),
        );
        return;
      }
      case 'remove_skill': {
        const p = this.parse(removeSkillPayload, proposal.payload);
        await this.writer.delete(manager, profile.id, 'skills', p.skillId);
        return;
      }
      case 'add_bullet': {
        const p = this.parse(addBulletPayload, proposal.payload);
        // An edit is the user's own text, so it needs no fabrication check; it still obeys the bullet limits.
        const text = (editedText ?? p.text).trim().replace(/\s+/g, ' ');
        if (!text || text.length > 500) throw new ProposalFailure('INVALID');
        const added = await this.writer.appendBullets(
          manager,
          profile.id,
          p.experienceId,
          [text],
        );
        if (!added) throw new ProposalFailure('ALREADY_EXISTS');
        if (editedText !== undefined)
          await manager.update(
            ProfileChangeProposal,
            { id: proposal.id },
            { payload: { ...p, text } },
          );
        return;
      }
      case 'add_certification': {
        const p = this.parse(addCertificationPayload, proposal.payload);
        const existing = await manager.findBy(Certification, {
          profileId: profile.id,
        });
        if (
          existing.some((c) => normalizeText(c.name) === normalizeText(p.name))
        )
          throw new ProposalFailure('ALREADY_EXISTS');
        await this.writer.create(
          manager,
          profile.id,
          'certifications',
          certificationInputSchema.parse({
            name: p.name,
            issuer: p.issuer,
            issueDate: p.issueDate,
          }),
        );
        return;
      }
    }
  }

  private parse<T>(
    schema: {
      safeParse(v: unknown): { success: true; data: T } | { success: false };
    },
    value: unknown,
  ): T {
    const result = schema.safeParse(value);
    if (!result.success) throw new ProposalFailure('INVALID');
    return result.data;
  }

  private failureCode(error: unknown): ProposalFailure['code'] | null {
    if (error instanceof ProposalFailure) return error.code;
    // The role or skill was deleted since the proposal was made.
    if (error instanceof NotFoundException) return 'STALE';
    if (error instanceof ApiException) {
      if (error.code === 'PROPOSAL_DECIDED' || error.code === 'NOT_FOUND')
        return null;
      if (error.getStatus() === 409) return 'ALREADY_EXISTS';
    }
    return null;
  }
}
