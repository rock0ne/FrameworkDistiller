// P0 item 1: no silent PDF truncation; an extraction manifest lists unread pages.
// P0 security: real SHA-256 (the old fallback was an FNV hash repeated 8 times).
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { test } from 'node:test';
import { parseFileInBrowser } from '../src/lib/clientParser.ts';
import { computeSha256Hex, sha256HexOfBytes } from '../src/lib/db.ts';
import { describeExtraction, formatPageRanges, missingPageNumbers, pageManifest } from '../src/lib/extraction.ts';
import { sha256Pure } from '../src/lib/sha256.ts';
import { makePdf } from './helpers/makePdf.ts';

const nodeSha = (b: Uint8Array) => crypto.createHash('sha256').update(b).digest('hex');

test('a 650-page PDF keeps every readable page (old cap was 600) and lists unreadable pages', async () => {
  const blanks = [5, 300, 640];
  const bytes = makePdf(650, blanks);
  const file = new File([bytes as Uint8Array<ArrayBuffer>], 'long-book.pdf', { type: 'application/pdf' });
  const parsed = await parseFileInBrowser(file);

  assert.equal(parsed.sections.length, 647, 'all 647 readable pages kept');
  const pageNums = parsed.sections.map((s) => s.pageNumber);
  assert.equal(Math.max(...(pageNums as number[])), 650, 'page 650 present (beyond the old 600 cap)');
  for (const b of blanks) assert.ok(!pageNums.includes(b), `blank page ${b} not invented`);

  assert.ok(parsed.extraction, 'manifest present');
  assert.equal(parsed.extraction!.unit, 'page');
  assert.equal(parsed.extraction!.totalUnits, 650);
  assert.equal(parsed.extraction!.extractedUnits, 647);
  assert.deepEqual(parsed.extraction!.unreadablePages, blanks);
  assert.equal(parsed.sha256, nodeSha(bytes), 'file pin is the real SHA-256 of the whole file');
});

test('manifest helpers', () => {
  assert.deepEqual(missingPageNumbers(6, [{ pageNumber: 1 }, { pageNumber: 2 }, { pageNumber: 5 }]), [3, 4, 6]);
  assert.equal(formatPageRanges([9, 3, 4, 5, 12, 13]), '3–5, 9, 12–13');
  const m = pageManifest(10, [1, 2, 3, 4, 5, 6, 7, 8].map((p) => ({ pageNumber: p })));
  assert.deepEqual(m.unreadablePages, [9, 10]);
  assert.match(describeExtraction(m)!, /Read 8 of 10 pages\. 2 pages have no readable text.*p\. 9–10/);
  assert.equal(describeExtraction(pageManifest(3, [1, 2, 3].map((p) => ({ pageNumber: p })))), null);
  assert.equal(describeExtraction(undefined), null, 'documents imported before v1.0.1 show nothing');
});

test('pure-JS SHA-256 matches Node for padding edge cases and known vectors', () => {
  assert.equal(sha256Pure(new Uint8Array()), 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855');
  assert.equal(
    sha256Pure(new TextEncoder().encode('abc')),
    'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad'
  );
  for (const len of [1, 55, 56, 57, 63, 64, 65, 119, 120, 128, 1000, 70_000]) {
    const buf = crypto.randomBytes(len);
    assert.equal(sha256Pure(new Uint8Array(buf)), nodeSha(buf), `length ${len}`);
  }
});

test('SHA-256 helpers give real digests with and without Web Crypto', async () => {
  const text = 'Framework Distiller — ünïcode ✓';
  const expected = nodeSha(new TextEncoder().encode(text));
  assert.equal(await computeSha256Hex(text), expected);

  const saved = Object.getOwnPropertyDescriptor(globalThis, 'crypto');
  Object.defineProperty(globalThis, 'crypto', { value: undefined, configurable: true });
  try {
    assert.equal(await computeSha256Hex(text), expected, 'fallback is real SHA-256, not FNV x8');
    const bytes = new Uint8Array(crypto.randomBytes(4096));
    assert.equal(await sha256HexOfBytes(bytes), nodeSha(bytes));
  } finally {
    if (saved) Object.defineProperty(globalThis, 'crypto', saved);
  }
});
