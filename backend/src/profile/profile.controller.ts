import {
  Body,
  Controller,
  Delete,
  Get,
  Headers,
  HttpCode,
  Param,
  Patch,
  Post,
  Put,
} from '@nestjs/common';
import { CurrentUser } from '@nestjs/authentication';
import { z } from 'zod';
import { ApiException } from '../common/filters/api-exception.filter.js';
import type { AuthUser } from '../users/users.repository.js';
import {
  profileHeaderSchema,
  reorderSchema,
  SECTION_SCHEMAS,
  sectionNameSchema,
  type ProfileHeaderInput,
  type SectionName,
} from './profile.schemas.js';
import { ProfileService } from './profile.service.js';
import type { ProfileView } from './profile.view.js';

/** If-Match carries the profile version the client last saw (optional optimistic locking). */
function parseIfMatch(value: string | undefined): number | undefined {
  if (value === undefined || value === '') return undefined;
  const version = Number(value.replace(/^W\//, '').replace(/"/g, ''));
  if (!Number.isInteger(version) || version < 1)
    throw new ApiException(422, 'VALIDATION_FAILED', 'Invalid If-Match header');
  return version;
}

/** Section bodies differ per section, so they are validated here against the matching schema. */
function parseSectionBody<S extends SectionName>(section: S, body: unknown) {
  const result = SECTION_SCHEMAS[section].safeParse(body);
  if (!result.success) {
    throw new ApiException(
      422,
      'VALIDATION_FAILED',
      'Validation failed',
      result.error.issues.map((i) => ({
        field: i.path.join('.'),
        message: i.message,
      })),
    );
  }
  return result.data;
}

const idSchema = z.uuid();

@Controller('profile')
export class ProfileController {
  constructor(private readonly profiles: ProfileService) {}

  @Get()
  get(@CurrentUser() user: AuthUser): Promise<ProfileView> {
    return this.profiles.get(user.id);
  }

  @Patch()
  updateHeader(
    @CurrentUser() user: AuthUser,
    @Body({ schema: profileHeaderSchema }) body: ProfileHeaderInput,
    @Headers('if-match') ifMatch?: string,
  ): Promise<ProfileView> {
    return this.profiles.updateHeader(user.id, body, parseIfMatch(ifMatch));
  }

  @Post(':section')
  create(
    @CurrentUser() user: AuthUser,
    @Param('section', { schema: sectionNameSchema }) section: SectionName,
    @Body() body: unknown,
  ): Promise<ProfileView> {
    return this.profiles.createEntry(
      user.id,
      section,
      parseSectionBody(section, body),
    );
  }

  @Put(':section/reorder')
  @HttpCode(204)
  async reorder(
    @CurrentUser() user: AuthUser,
    @Param('section', { schema: sectionNameSchema }) section: SectionName,
    @Body({ schema: reorderSchema }) body: z.infer<typeof reorderSchema>,
  ): Promise<void> {
    await this.profiles.reorder(user.id, section, body.ids);
  }

  @Put(':section/:id')
  update(
    @CurrentUser() user: AuthUser,
    @Param('section', { schema: sectionNameSchema }) section: SectionName,
    @Param('id', { schema: idSchema }) id: string,
    @Body() body: unknown,
    @Headers('if-match') ifMatch?: string,
  ): Promise<ProfileView> {
    return this.profiles.updateEntry(
      user.id,
      section,
      id,
      parseSectionBody(section, body),
      parseIfMatch(ifMatch),
    );
  }

  @Delete(':section/:id')
  @HttpCode(204)
  async remove(
    @CurrentUser() user: AuthUser,
    @Param('section', { schema: sectionNameSchema }) section: SectionName,
    @Param('id', { schema: idSchema }) id: string,
  ): Promise<void> {
    await this.profiles.deleteEntry(user.id, section, id);
  }
}
