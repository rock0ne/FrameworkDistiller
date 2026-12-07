// Builds a small but valid multi-page PDF in memory for parser tests. Each page gets three
// lines of distinct, deterministic words (so header/footer stripping cannot remove them);
// pages listed in `blankPages` get an empty content stream (no text layer).

const WORDS = (
  'access audit baseline boundary control credential detection encryption firewall governance ' +
  'hardening identity incident inventory logging malware monitoring network patching phishing ' +
  'privilege recovery resilience retention review risk segmentation sensor session supplier ' +
  'telemetry threat token training vendor vulnerability workload zone asset backup'
).split(' ');

function lineFor(page: number, line: number): string {
  let seed = (page * 7919 + line * 104729) >>> 0;
  const out: string[] = [];
  for (let i = 0; i < 9; i++) {
    seed = (Math.imul(seed, 1103515245) + 12345) >>> 0;
    out.push(WORDS[seed % WORDS.length]);
  }
  return `${out.join(' ')} item${page}x${line}`;
}

export function pageText(page: number): string {
  return [0, 1, 2].map((l) => lineFor(page, l)).join('\n');
}

export function makePdf(pageCount: number, blankPages: number[] = []): Uint8Array {
  const blank = new Set(blankPages);
  const objects: string[] = [];
  // 1 catalog, 2 pages, 3 font, then (page, content) pairs
  const pageObjNums: number[] = [];
  for (let i = 0; i < pageCount; i++) pageObjNums.push(4 + i * 2);

  objects[1] = '<< /Type /Catalog /Pages 2 0 R >>';
  objects[2] = `<< /Type /Pages /Kids [${pageObjNums.map((n) => `${n} 0 R`).join(' ')}] /Count ${pageCount} >>`;
  objects[3] = '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>';
  for (let i = 0; i < pageCount; i++) {
    const pageNo = i + 1;
    const pObj = 4 + i * 2;
    const cObj = pObj + 1;
    let stream = '';
    if (!blank.has(pageNo)) {
      const lines = pageText(pageNo).split('\n');
      stream =
        'BT /F1 11 Tf 72 720 Td 14 TL ' +
        lines.map((l) => `(${l}) Tj T*`).join(' ') +
        ' ET';
    }
    objects[pObj] =
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] ` +
      `/Resources << /Font << /F1 3 0 R >> >> /Contents ${cObj} 0 R >>`;
    objects[cObj] = `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`;
  }

  let body = '%PDF-1.4\n';
  const offsets: number[] = [];
  for (let n = 1; n < objects.length; n++) {
    offsets[n] = body.length;
    body += `${n} 0 obj\n${objects[n]}\nendobj\n`;
  }
  const xrefAt = body.length;
  body += `xref\n0 ${objects.length}\n0000000000 65535 f \n`;
  for (let n = 1; n < objects.length; n++) body += `${String(offsets[n]).padStart(10, '0')} 00000 n \n`;
  body += `trailer\n<< /Size ${objects.length} /Root 1 0 R >>\nstartxref\n${xrefAt}\n%%EOF\n`;
  return new TextEncoder().encode(body);
}
