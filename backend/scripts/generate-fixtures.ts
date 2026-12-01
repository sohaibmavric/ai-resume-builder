/**
 * Regenerates the binary resume fixtures from test/fixtures/resumes/sample-swe.txt:
 *   sample-swe.pdf   text-based PDF (Chromium print)
 *   sample-swe.docx  minimal WordprocessingML document
 *   scanned.pdf      image-only PDF (no text layer) to exercise NO_TEXT
 *   not-a-resume.png an image, to exercise UNSUPPORTED_TYPE
 * Run: node scripts/generate-fixtures.ts   (Node 24 strips types natively)
 */
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import JSZip from 'jszip';
import { PDFDocument } from 'pdf-lib';
import { chromium } from 'playwright';

const dir = join(import.meta.dirname, '..', 'test', 'fixtures', 'resumes');
const source = await readFile(join(dir, 'sample-swe.txt'), 'utf8');
const lines = source.trimEnd().split('\n');

const escapeHtml = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const escapeXml = escapeHtml;

const html = `<!doctype html><html><head><meta charset="utf-8"><style>
  body { font-family: Arial, Helvetica, sans-serif; font-size: 11pt; margin: 0.6in; }
  p { margin: 0 0 4px; } h2 { font-size: 12pt; margin: 14px 0 6px; }
</style></head><body>${lines
  .map((l) =>
    /^[A-Z ]{4,}$/.test(l)
      ? `<h2>${escapeHtml(l)}</h2>`
      : l
        ? `<p>${escapeHtml(l)}</p>`
        : '',
  )
  .join('\n')}</body></html>`;

const browser = await chromium.launch();
try {
  const page = await browser.newPage({
    viewport: { width: 816, height: 1056 },
  });
  await page.setContent(html);
  await writeFile(
    join(dir, 'sample-swe.pdf'),
    await page.pdf({ format: 'Letter', printBackground: true }),
  );

  // Image-only PDF: a screenshot of the same page, embedded as a picture.
  const png = await page.screenshot({ fullPage: true });
  await writeFile(join(dir, 'not-a-resume.png'), png);
  const scanned = await PDFDocument.create();
  const image = await scanned.embedPng(png);
  const pdfPage = scanned.addPage([612, 792]);
  const scale = Math.min(612 / image.width, 792 / image.height);
  pdfPage.drawImage(image, {
    x: 0,
    y: 792 - image.height * scale,
    width: image.width * scale,
    height: image.height * scale,
  });
  await writeFile(join(dir, 'scanned.pdf'), await scanned.save());
} finally {
  await browser.close();
}

const zip = new JSZip();
zip.file(
  '[Content_Types].xml',
  `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>`,
);
zip.file(
  '_rels/.rels',
  `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>`,
);
zip.file(
  'word/document.xml',
  `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${lines
    .map(
      (l) =>
        `<w:p><w:r><w:t xml:space="preserve">${escapeXml(l)}</w:t></w:r></w:p>`,
    )
    .join('')}</w:body></w:document>`,
);
await writeFile(
  join(dir, 'sample-swe.docx'),
  await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' }),
);

console.log('Fixtures written to', dir);
