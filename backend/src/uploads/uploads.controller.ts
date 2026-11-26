import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Post,
  Res,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { CurrentUser } from '@nestjs/authentication';
import { FileInterceptor } from '@nestjs/platform-express';
import type { Response } from 'express';
import { z } from 'zod';
import { ApiException } from '../common/filters/api-exception.filter.js';
import type { ProfileView } from '../profile/profile.view.js';
import type { AuthUser } from '../users/users.repository.js';
import type { MergeResult } from './profile-merge.service.js';
import {
  UploadsService,
  type UploadAccepted,
  type UploadView,
} from './uploads.service.js';

const idSchema = z.uuid();

/** The parts of multer's in-memory file this controller uses. */
interface UploadedResumeFile {
  buffer: Buffer;
  originalname: string;
  size: number;
}

const confirmSchema = z.strictObject({
  draft: z.unknown(),
  decisions: z
    .array(
      z.strictObject({
        key: z.string().max(60),
        action: z.enum(['add', 'skip', 'replace', 'merge_bullets']),
      }),
    )
    .max(500)
    .default([]),
});

/** Multer needs the limit when the decorator is evaluated (before config loads): env override or the 10 MB spec default. */
const MAX_UPLOAD_BYTES = Number(process.env.UPLOAD_MAX_BYTES) || 10 * 1024 * 1024;

@Controller('uploads')
export class UploadsController {
  constructor(private readonly uploads: UploadsService) {}

  @Post()
  @HttpCode(202)
  @UseInterceptors(
    FileInterceptor('file', {
      limits: { fileSize: MAX_UPLOAD_BYTES, files: 1, fields: 5 },
    }),
  )
  create(
    @CurrentUser() user: AuthUser,
    @UploadedFile() file?: UploadedResumeFile,
  ): Promise<UploadAccepted> {
    if (!file)
      throw new ApiException(
        422,
        'VALIDATION_FAILED',
        'Attach a file in the "file" field',
      );
    return this.uploads.create(user.id, file);
  }

  @Get()
  list(@CurrentUser() user: AuthUser): Promise<UploadView[]> {
    return this.uploads.list(user.id);
  }

  @Get(':id')
  get(
    @CurrentUser() user: AuthUser,
    @Param('id', { schema: idSchema }) id: string,
  ): Promise<UploadView> {
    return this.uploads.get(user.id, id);
  }

  @Post(':id/confirm')
  @HttpCode(200)
  confirm(
    @CurrentUser() user: AuthUser,
    @Param('id', { schema: idSchema }) id: string,
    @Body({ schema: confirmSchema }) body: z.infer<typeof confirmSchema>,
  ): Promise<{ profile: ProfileView; result: MergeResult }> {
    return this.uploads.confirm(user.id, id, body.draft, body.decisions);
  }

  @Post(':id/discard')
  @HttpCode(204)
  async discard(
    @CurrentUser() user: AuthUser,
    @Param('id', { schema: idSchema }) id: string,
  ): Promise<void> {
    await this.uploads.discard(user.id, id);
  }

  @Post(':id/reparse')
  @HttpCode(202)
  reparse(
    @CurrentUser() user: AuthUser,
    @Param('id', { schema: idSchema }) id: string,
  ): Promise<UploadAccepted> {
    return this.uploads.reparse(user.id, id);
  }

  @Get(':id/file')
  async file(
    @CurrentUser() user: AuthUser,
    @Param('id', { schema: idSchema }) id: string,
    @Res() res: Response,
  ): Promise<void> {
    const { buffer, filename, mimeType } = await this.uploads.file(user.id, id);
    res.attachment(filename); // RFC 6266 encoding via the content-disposition package
    res.setHeader('Content-Type', mimeType);
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.send(buffer);
  }

  @Delete(':id')
  @HttpCode(204)
  async remove(
    @CurrentUser() user: AuthUser,
    @Param('id', { schema: idSchema }) id: string,
  ): Promise<void> {
    await this.uploads.remove(user.id, id);
  }
}
