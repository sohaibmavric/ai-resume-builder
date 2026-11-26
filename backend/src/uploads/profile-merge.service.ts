import { Injectable } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import type { ProfileDraft } from '../ai/schemas/profile-draft.schema.js';
import { ApiException } from '../common/filters/api-exception.filter.js';
import { normalizeTerm } from '../matching/normalizer.js';
import { Profile } from '../profile/entities/profile.entity.js';
import {
  dateInput,
  SECTION_SCHEMAS,
  toIsoDate,
  type SectionInput,
  type SectionName,
} from '../profile/profile.schemas.js';
import type { ProfileAggregate } from '../profile/profile.view.js';
import { ProfileWriter } from '../profile/profile.writer.js';

export type MergeKind = 'added' | 'duplicate' | 'conflict';
export type MergeAction = 'add' | 'skip' | 'replace' | 'merge_bullets';
export type MergeSection = 'contact' | 'headline' | Exclude<SectionName, never>;

export interface MergePlanItem {
  /** Stable within a draft: `experiences.2`, `contact.email`, … */
  key: string;
  section: MergeSection;
  kind: MergeKind;
  existingId: string | null;
  summary: string;
  defaultAction: MergeAction;
  allowedActions: MergeAction[];
  /** Problems the user must fix in the draft before this item can be added (e.g. an unreadable date). */
  issues: string[];
}

export interface MergeDecision {
  key: string;
  action: MergeAction;
}

export interface MergeResult {
  added: number;
  replaced: number;
  bulletsMerged: number;
  skipped: number;
}

const CONTACT_FIELDS = ['fullName', 'email', 'phone', 'location'] as const;

const norm = (v: string | null | undefined) => normalizeTerm(v ?? '');
const validDate = (v: string | null | undefined): v is string =>
  !!v && dateInput.safeParse(v).success;

/** Compares links by host + path: protocol, `www.` and trailing slashes do not make a new link. */
export function canonicalUrl(url: string): string {
  return url.trim().toLowerCase().replace(/^https?:\/\//, '').replace(/^www\./, '').replace(/\/+$/, '');
}

const isCleanHttpUrl = (url: string) => /^https?:\/\/\S+$/i.test(url.trim());

function range(
  start: string | null,
  end: string | null,
): [string, string] | null {
  if (!validDate(start)) return null;
  return [
    toIsoDate(start).date,
    validDate(end) ? toIsoDate(end).date : '9999-12-31',
  ];
}

function overlaps(
  a: [string, string] | null,
  b: [string, string] | null,
): boolean {
  if (!a || !b) return true; // unknown dates: same company + title is enough
  return a[0] <= b[1] && b[0] <= a[1];
}

/**
 * Turns a parsed (and user-reviewed) draft into profile changes without duplicating what the profile has
 * (FR-014). Pure planning + an apply step that writes through ProfileWriter inside the caller's transaction.
 */
@Injectable()
export class ProfileMergeService {
  constructor(private readonly writer: ProfileWriter) {}

  plan(draft: ProfileDraft, profile: ProfileAggregate): MergePlanItem[] {
    const items: MergePlanItem[] = [];
    const p = profile.profile;

    for (const field of CONTACT_FIELDS) {
      const value = draft.contact[field]?.value?.trim();
      if (!value) continue;
      const current = p[field];
      items.push(
        this.scalar(`contact.${field}`, 'contact', field, value, current),
      );
    }
    if (draft.headline?.value?.trim())
      items.push(
        this.scalar(
          'headline',
          'headline',
          'headline',
          draft.headline.value.trim(),
          p.headline,
        ),
      );

    const existingLinks = new Set(p.links.map((l) => canonicalUrl(l.url)));
    draft.contact.links.forEach((link, i) => {
      const canonical = canonicalUrl(link.url);
      const dup = existingLinks.has(canonical);
      existingLinks.add(canonical);
      items.push(
        this.item(
          `contact.links.${i}`,
          'contact',
          dup ? 'duplicate' : 'added',
          null,
          `${link.label}: ${link.url}`,
        ),
      );
    });

    draft.summaries.forEach((text, i) => {
      const existing = profile.summaries.find(
        (s) => norm(s.text) === norm(text),
      );
      items.push(
        this.item(
          `summaries.${i}`,
          'summaries',
          existing ? 'duplicate' : 'added',
          existing?.id ?? null,
          text.slice(0, 80),
        ),
      );
    });

    draft.experiences.forEach((e, i) => {
      const draftRange = range(
        e.startDate.value,
        e.isCurrent ? null : (e.endDate?.value ?? null),
      );
      const existing = profile.experiences.find(
        (x) =>
          norm(x.company) === norm(e.company.value) &&
          norm(x.title) === norm(e.title.value) &&
          overlaps(draftRange, [x.startDate, x.endDate ?? '9999-12-31']),
      );
      const issues: string[] = [];
      if (!e.company.value.trim()) issues.push('Company is missing');
      if (!e.title.value.trim()) issues.push('Title is missing');
      if (!validDate(e.startDate.value))
        issues.push('Start date is missing or unreadable (use YYYY-MM)');
      if (!e.isCurrent && !validDate(e.endDate?.value))
        issues.push(
          'End date is missing or unreadable (use YYYY-MM), or mark the role as current',
        );
      const label = `${e.title.value} at ${e.company.value}`;
      if (!existing) {
        items.push({
          ...this.item(`experiences.${i}`, 'experiences', 'added', null, label),
          issues,
        });
        return;
      }
      const known = new Set(existing.bullets.map((b) => norm(b.text)));
      const newBullets = e.bullets.filter((b) => !known.has(norm(b))).length;
      items.push({
        key: `experiences.${i}`,
        section: 'experiences',
        kind: 'duplicate',
        existingId: existing.id,
        summary: newBullets
          ? `${label} (already in profile, ${newBullets} new bullet${newBullets > 1 ? 's' : ''})`
          : `${label} (already in profile)`,
        defaultAction: newBullets ? 'merge_bullets' : 'skip',
        allowedActions: ['skip', 'merge_bullets', 'replace'],
        issues: [],
      });
    });

    draft.educations.forEach((e, i) => {
      const existing = profile.educations.find(
        (x) =>
          norm(x.institution) === norm(e.institution.value) &&
          norm(x.degree) === norm(e.degree),
      );
      const issues = e.institution.value.trim()
        ? []
        : ['Institution is missing'];
      const label = [e.degree, e.fieldOfStudy, e.institution.value]
        .filter(Boolean)
        .join(', ');
      items.push({
        ...this.item(
          `educations.${i}`,
          'educations',
          existing ? 'duplicate' : 'added',
          existing?.id ?? null,
          label,
        ),
        issues,
      });
    });

    const seenSkills = new Map(
      profile.skills.map((s) => [s.normalizedName, s.id]),
    );
    draft.skills.forEach((s, i) => {
      const key = norm(s.name);
      const existingId = seenSkills.get(key);
      const duplicate = seenSkills.has(key);
      if (!duplicate) seenSkills.set(key, '');
      items.push(
        this.item(
          `skills.${i}`,
          'skills',
          duplicate ? 'duplicate' : 'added',
          existingId || null,
          s.name,
        ),
      );
    });

    draft.certifications.forEach((c, i) => {
      const existing = profile.certifications.find(
        (x) => norm(x.name) === norm(c.name),
      );
      items.push(
        this.item(
          `certifications.${i}`,
          'certifications',
          existing ? 'duplicate' : 'added',
          existing?.id ?? null,
          c.name,
        ),
      );
    });

    draft.projects.forEach((x, i) => {
      const existing = profile.projects.find(
        (p2) => norm(p2.name) === norm(x.name),
      );
      items.push(
        this.item(
          `projects.${i}`,
          'projects',
          existing ? 'duplicate' : 'added',
          existing?.id ?? null,
          x.name,
        ),
      );
    });

    draft.otherItems.forEach((x, i) => {
      const existing = profile.items.find(
        (p2) => p2.type === x.type && norm(p2.title) === norm(x.title),
      );
      items.push(
        this.item(
          `items.${i}`,
          'items',
          existing ? 'duplicate' : 'added',
          existing?.id ?? null,
          `${x.sectionTitle}: ${x.title}`,
        ),
      );
    });

    return items;
  }

  /** Applies decisions (missing ones use the item's default) inside the caller's transaction. */
  async apply(
    manager: EntityManager,
    profile: ProfileAggregate,
    draft: ProfileDraft,
    decisions: MergeDecision[],
  ): Promise<MergeResult> {
    const plan = this.plan(draft, profile);
    const chosen = new Map(decisions.map((d) => [d.key, d.action]));
    const result: MergeResult = {
      added: 0,
      replaced: 0,
      bulletsMerged: 0,
      skipped: 0,
    };
    const profileId = profile.profile.id;
    const contactChanges: Partial<
      Record<(typeof CONTACT_FIELDS)[number] | 'headline', string>
    > = {};
    const newLinks = [...profile.profile.links];
    let hasDefaultSummary = profile.summaries.some((s) => s.isDefault);

    for (const item of plan) {
      const action = chosen.get(item.key) ?? item.defaultAction;
      if (!item.allowedActions.includes(action)) {
        throw new ApiException(
          422,
          'VALIDATION_FAILED',
          `Action "${action}" is not allowed for ${item.key}`,
          [
            {
              field: item.key,
              message: `Allowed: ${item.allowedActions.join(', ')}`,
            },
          ],
        );
      }
      if (action === 'skip') {
        result.skipped += 1;
        continue;
      }
      if (item.issues.length) {
        throw new ApiException(
          422,
          'VALIDATION_FAILED',
          'Fix the highlighted fields before importing',
          [{ field: item.key, message: item.issues.join('; ') }],
        );
      }
      const [section, indexOrField, linkIndex] = item.key.split('.') as [
        string,
        string,
        string?,
      ];

      if (section === 'contact' && indexOrField === 'links') {
        const link = draft.contact.links[Number(linkIndex)]!;
        if (isCleanHttpUrl(link.url) && newLinks.length < 10)
          newLinks.push({ label: link.label.slice(0, 40), url: link.url });
        result.added += 1;
        continue;
      }
      if (section === 'contact' || section === 'headline') {
        const field = (
          section === 'headline' ? 'headline' : indexOrField
        ) as keyof typeof contactChanges;
        const value =
          section === 'headline'
            ? draft.headline!.value
            : draft.contact[field as (typeof CONTACT_FIELDS)[number]]!.value;
        contactChanges[field] = value.trim();
        result[action === 'replace' ? 'replaced' : 'added'] += 1;
        continue;
      }

      const index = Number(indexOrField);
      const sectionName = section as SectionName;
      if (
        action === 'merge_bullets' &&
        sectionName === 'experiences' &&
        item.existingId
      ) {
        result.bulletsMerged += await this.writer.appendBullets(
          manager,
          profileId,
          item.existingId,
          draft.experiences[index]!.bullets,
        );
        continue;
      }
      const input = this.toSectionInput(sectionName, draft, index, item.key);
      if (sectionName === 'summaries') {
        const summary = input as SectionInput<'summaries'>;
        summary.isDefault = !hasDefaultSummary;
        hasDefaultSummary = true;
      }
      if (action === 'replace' && item.existingId) {
        await this.writer.update(
          manager,
          profileId,
          sectionName,
          item.existingId,
          input,
        );
        result.replaced += 1;
      } else {
        await this.writer.create(manager, profileId, sectionName, input);
        result.added += 1;
      }
    }

    const headerChanges: Record<string, unknown> = { ...contactChanges };
    if (newLinks.length !== profile.profile.links.length)
      headerChanges.links = newLinks;
    if (Object.keys(headerChanges).length)
      await manager.update(Profile, { id: profileId }, headerChanges);
    return result;
  }

  private scalar(
    key: string,
    section: MergeSection,
    field: string,
    value: string,
    current: string | null,
  ): MergePlanItem {
    if (!current)
      return this.item(key, section, 'added', null, `${field}: ${value}`);
    if (norm(current) === norm(value))
      return this.item(key, section, 'duplicate', null, `${field}: ${value}`);
    return {
      key,
      section,
      kind: 'conflict',
      existingId: null,
      summary: `${field}: "${current}" → "${value}"`,
      defaultAction: 'skip',
      allowedActions: ['skip', 'replace'],
      issues: [],
    };
  }

  private item(
    key: string,
    section: MergeSection,
    kind: MergeKind,
    existingId: string | null,
    summary: string,
  ): MergePlanItem {
    return {
      key,
      section,
      kind,
      existingId,
      summary,
      defaultAction: kind === 'added' ? 'add' : 'skip',
      allowedActions:
        kind === 'added'
          ? ['add', 'skip']
          : existingId
            ? ['skip', 'replace']
            : ['skip'],
      issues: [],
    };
  }

  /** Maps one draft entry to the section's API input and validates it with the same schema as manual entry. */
  private toSectionInput(
    section: SectionName,
    draft: ProfileDraft,
    index: number,
    key: string,
  ): SectionInput<SectionName> {
    const raw = ((): unknown => {
      switch (section) {
        case 'summaries':
          return {
            label: `Imported summary ${index + 1}`,
            text: draft.summaries[index],
            isDefault: false,
          };
        case 'experiences': {
          const e = draft.experiences[index]!;
          return {
            company: e.company.value,
            title: e.title.value,
            location: e.location,
            startDate: e.startDate.value,
            endDate: e.isCurrent ? null : (e.endDate?.value ?? null),
            isCurrent: e.isCurrent,
            bullets: e.bullets
              .filter((b) => b.trim())
              .map((text) => ({ text })),
          };
        }
        case 'educations': {
          const e = draft.educations[index]!;
          return {
            institution: e.institution.value,
            degree: e.degree,
            fieldOfStudy: e.fieldOfStudy,
            startDate: validDate(e.startDate) ? e.startDate : null,
            endDate: validDate(e.endDate) ? e.endDate : null,
            grade: e.grade,
            details: e.details,
          };
        }
        case 'skills': {
          const s = draft.skills[index]!;
          return {
            name: s.name,
            category: s.category,
            proficiency: s.proficiency,
          };
        }
        case 'certifications': {
          const c = draft.certifications[index]!;
          return {
            name: c.name,
            issuer: c.issuer,
            issueDate: validDate(c.issueDate) ? c.issueDate : null,
          };
        }
        case 'projects': {
          const x = draft.projects[index]!;
          return {
            name: x.name,
            description: x.description,
            url: x.url && /^https?:\/\//i.test(x.url) ? x.url : null,
            bullets: x.bullets,
          };
        }
        case 'items': {
          const x = draft.otherItems[index]!;
          return {
            type: x.type,
            sectionTitle: x.sectionTitle,
            title: x.title,
            subtitle: x.subtitle,
            date: validDate(x.date) ? x.date : null,
            description: x.description,
          };
        }
      }
    })();
    const parsed = SECTION_SCHEMAS[section].safeParse(raw);
    if (!parsed.success) {
      throw new ApiException(
        422,
        'VALIDATION_FAILED',
        'Fix the highlighted fields before importing',
        parsed.error.issues.map((i) => ({
          field: `${key}.${i.path.join('.')}`,
          message: i.message,
        })),
      );
    }
    return parsed.data as SectionInput<SectionName>;
  }
}
