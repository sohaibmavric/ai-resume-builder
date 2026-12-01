import { paperDocument } from './preview-pane';

describe('paperDocument', () => {
  const html = '<html><head><title>x</title></head><body>hi</body></html>';

  it('sizes the sheet to the paper and uses the design margins as padding', () => {
    const letter = paperDocument(html, { pageSize: 'letter', marginsIn: 0.75 });
    expect(letter).toContain('width:816px');
    expect(letter).toContain('padding:72px');
    expect(paperDocument(html, { pageSize: 'a4', marginsIn: 0.5 })).toContain('width:794px');
  });

  it('marks page breaks at every page height and keeps the original document', () => {
    const doc = paperDocument(html, { pageSize: 'letter', marginsIn: 1 });
    expect(doc).toContain('0 1055px/100% 1px');
    expect(doc).toContain('0 2111px/100% 1px');
    expect(doc).toContain('<body>hi</body>');
    expect(doc.indexOf('<style>')).toBeLessThan(doc.indexOf('</head>'));
  });
});
