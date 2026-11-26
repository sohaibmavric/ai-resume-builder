import { Injectable } from '@nestjs/common';
import { fileTypeFromBuffer } from 'file-type';
import mammoth from 'mammoth';
import { ApiException } from '../common/filters/api-exception.filter.js';

export const PDF_MIME = 'application/pdf';
export const DOCX_MIME =
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document';

/** Fewer characters than this means an image-only scan (no OCR in v1) or an empty document. */
export const MIN_TEXT_CHARS = 200;
export const MAX_TEXT_CHARS = 40_000;
/** A real resume DOCX expands to a few MB at most; anything bigger is treated as a zip bomb. */
export const MAX_DOCX_UNCOMPRESSED_BYTES = 50 * 1024 * 1024;
/** Extraction runs inside the upload request: bound it. */
export const EXTRACTION_TIMEOUT_MS = 20_000;

function withTimeout<T>(work: Promise<T>, ms: number): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(
      () => reject(new ApiException(422, 'UNREADABLE', 'This file took too long to read. Try exporting it again.')),
      ms,
    );
  });
  return Promise.race([work, timeout]).finally(() => clearTimeout(timer));
}

export interface ExtractedDocument {
  mimeType: typeof PDF_MIME | typeof DOCX_MIME;
  text: string;
}

/** Loads PDF text; injectable so tests can simulate encrypted or broken files. */
export type PdfTextLoader = (data: Uint8Array) => Promise<string>;

export const loadPdfText: PdfTextLoader = async (data) => {
  const { getDocument } = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const task = getDocument({ data, disableFontFace: true, useSystemFonts: false, verbosity: 0 });
  const doc = await task.promise;
  try {
    const pages: string[] = [];
    for (let n = 1; n <= doc.numPages; n += 1) {
      const page = await doc.getPage(n);
      const content = await page.getTextContent();
      let text = '';
      // Join runs like pdftotext: a space only where there is a visible horizontal gap (font-subset switches
      // inside a word, e.g. "Ramírez-Łukasz", produce adjacent runs that must not be split).
      let prevEnd: number | null = null;
      let prevY: number | null = null;
      for (const item of content.items) {
        if (!('str' in item)) continue;
        const x = item.transform[4] as number;
        const y = item.transform[5] as number;
        const fontSize = Math.hypot(item.transform[0] as number, item.transform[1] as number) || 10;
        if (prevEnd !== null && prevY !== null && Math.abs(y - prevY) < fontSize * 0.5) {
          const gap = x - prevEnd;
          if (gap > fontSize * 0.15 && !text.endsWith(' ') && !item.str.startsWith(' ')) text += ' ';
        } else if (prevEnd !== null && !text.endsWith('\n')) {
          text += '\n';
        }
        text += item.str;
        prevEnd = x + item.width;
        prevY = y;
        if (item.hasEOL) {
          text += '\n';
          prevEnd = null;
          prevY = null;
        }
      }
      pages.push(text);
    }
    return pages.join('\n');
  } finally {
    await task.destroy();
  }
};

/**
 * Sniffs the real file type (never trusts the extension or client MIME) and extracts plain text.
 * Rejects with the contract's codes: 415 UNSUPPORTED_TYPE, 422 ENCRYPTED / NO_TEXT / UNREADABLE.
 */
@Injectable()
export class TextExtractor {
  /** Overridable in tests (encrypted / corrupt PDFs). */
  pdfLoader: PdfTextLoader = loadPdfText;

  async extract(buffer: Buffer): Promise<ExtractedDocument> {
    const type = await fileTypeFromBuffer(buffer);
    if (type?.mime === PDF_MIME)
      return { mimeType: PDF_MIME, text: await withTimeout(this.fromPdf(buffer), EXTRACTION_TIMEOUT_MS) };
    if (type?.mime === DOCX_MIME)
      return { mimeType: DOCX_MIME, text: await withTimeout(this.fromDocx(buffer), EXTRACTION_TIMEOUT_MS) };
    throw new ApiException(
      415,
      'UNSUPPORTED_TYPE',
      'Upload a PDF or DOCX resume',
    );
  }

  private async fromPdf(buffer: Buffer): Promise<string> {
    let raw: string;
    try {
      raw = await this.pdfLoader(new Uint8Array(buffer));
    } catch (error) {
      if ((error as Error)?.name === 'PasswordException') {
        throw new ApiException(
          422,
          'ENCRYPTED',
          'This PDF is password-protected. Remove the password and upload again.',
        );
      }
      throw new ApiException(
        422,
        'UNREADABLE',
        'We could not read this PDF. Try exporting it again or upload a DOCX.',
      );
    }
    return this.checked(raw);
  }

  private async fromDocx(buffer: Buffer): Promise<string> {
    this.assertSafeZip(buffer);
    let raw: string;
    try {
      raw = (await mammoth.extractRawText({ buffer })).value;
    } catch {
      throw new ApiException(
        422,
        'UNREADABLE',
        'We could not read this DOCX file.',
      );
    }
    return this.checked(raw);
  }

  private checked(raw: string): string {
    const text = raw
      .replace(/\r\n?/g, '\n')
      .replace(/[ \t ]+/g, ' ')
      .replace(/ *\n */g, '\n')
      .replace(/\n{3,}/g, '\n\n')
      .trim();
    if (text.replace(/\s/g, '').length < MIN_TEXT_CHARS) {
      throw new ApiException(
        422,
        'NO_TEXT',
        'We found almost no text in this file. Scanned resumes are not supported yet: upload a text-based PDF or DOCX, or enter your details manually.',
      );
    }
    return text.slice(0, MAX_TEXT_CHARS);
  }

  /**
   * Sums the uncompressed sizes recorded in the ZIP central directory (nothing is decompressed) and rejects archives
   * that would expand too far. ZIP64 or malformed archives are rejected: a resume DOCX never needs them.
   */
  private assertSafeZip(buffer: Buffer): void {
    const reject = (message: string): never => {
      throw new ApiException(422, 'UNREADABLE', message);
    };
    const EOCD = 0x06054b50;
    const CENTRAL = 0x02014b50;
    // End-of-central-directory record: last 22 bytes + up to 64 KiB of comment.
    let eocd = -1;
    for (let i = buffer.length - 22; i >= Math.max(0, buffer.length - 22 - 0xffff); i -= 1) {
      if (buffer.readUInt32LE(i) === EOCD) {
        eocd = i;
        break;
      }
    }
    if (eocd < 0) reject('We could not read this DOCX file.');
    const entries = buffer.readUInt16LE(eocd + 10);
    let offset = buffer.readUInt32LE(eocd + 16);
    if (entries === 0xffff || offset === 0xffffffff) reject('This DOCX uses an unsupported archive format.');
    let total = 0;
    for (let n = 0; n < entries; n += 1) {
      if (offset + 46 > buffer.length || buffer.readUInt32LE(offset) !== CENTRAL) reject('We could not read this DOCX file.');
      const uncompressed = buffer.readUInt32LE(offset + 24);
      if (uncompressed === 0xffffffff) reject('This DOCX uses an unsupported archive format.');
      total += uncompressed;
      if (total > MAX_DOCX_UNCOMPRESSED_BYTES) reject('This DOCX expands to an unexpectedly large size and was rejected.');
      offset += 46 + buffer.readUInt16LE(offset + 28) + buffer.readUInt16LE(offset + 30) + buffer.readUInt16LE(offset + 32);
    }
  }
}
