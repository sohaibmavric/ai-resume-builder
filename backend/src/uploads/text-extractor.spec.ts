import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { DOCX_MIME, PDF_MIME, TextExtractor } from './text-extractor.js';

const fixture = (name: string) =>
  readFile(
    join(import.meta.dirname, '..', '..', 'test', 'fixtures', 'resumes', name),
  );

describe('TextExtractor', () => {
  const extractor = new TextExtractor();

  it('extracts text from a text-based PDF', async () => {
    const { mimeType, text } = await extractor.extract(
      await fixture('sample-swe.pdf'),
    );
    expect(mimeType).toBe(PDF_MIME);
    expect(text).toContain('Jordan Rivera');
    expect(text).toContain('Cut API p95 latency by 40%');
    expect(text).toContain('EXPERIENCE');
  });

  it('extracts text from a DOCX', async () => {
    const { mimeType, text } = await extractor.extract(
      await fixture('sample-swe.docx'),
    );
    expect(mimeType).toBe(DOCX_MIME);
    expect(text).toContain('Senior Backend Engineer | Acme Cloud');
  });

  it('rejects an image-only (scanned) PDF with NO_TEXT', async () => {
    await expect(
      extractor.extract(await fixture('scanned.pdf')),
    ).rejects.toMatchObject({
      code: 'NO_TEXT',
      getStatus: expect.any(Function),
    });
  });

  it('rejects non-PDF/DOCX content regardless of extension with 415', async () => {
    const err = await extractor
      .extract(await fixture('not-a-resume.png'))
      .catch((e: unknown) => e);
    expect(err).toMatchObject({ code: 'UNSUPPORTED_TYPE' });
    expect((err as { getStatus(): number }).getStatus()).toBe(415);
    await expect(
      extractor.extract(Buffer.from('plain text pretending to be a pdf')),
    ).rejects.toMatchObject({ code: 'UNSUPPORTED_TYPE' });
  });

  it('maps a password-protected PDF to ENCRYPTED and a broken one to UNREADABLE', async () => {
    const pdf = await fixture('sample-swe.pdf');
    const encrypted = new TextExtractor();
    encrypted.pdfLoader = async () => {
      const e = new Error('No password given');
      e.name = 'PasswordException';
      throw e;
    };
    await expect(encrypted.extract(pdf)).rejects.toMatchObject({
      code: 'ENCRYPTED',
    });
    const broken = new TextExtractor();
    broken.pdfLoader = async () => {
      throw new Error('Invalid PDF structure');
    };
    await expect(broken.extract(pdf)).rejects.toMatchObject({
      code: 'UNREADABLE',
    });
  });
});

describe('TextExtractor zip-bomb guard', () => {
  it('rejects a DOCX that would expand beyond the limit, without decompressing it', async () => {
    const { default: JSZip } = await import('jszip');
    const zip = new JSZip();
    zip.file('[Content_Types].xml', '<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>');
    zip.file('word/document.xml', 'A'.repeat(60 * 1024 * 1024));
    const bomb = await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
    expect(bomb.length).toBeLessThan(1024 * 1024);
    await expect(new TextExtractor().extract(bomb)).rejects.toMatchObject({ code: 'UNREADABLE' });
  });
});
