// 1.1.2: one codebase, two editions. The public build has no sign-in or sync code.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import * as pub from '../src/edition.public.ts';

const read = (f: string) => readFileSync(new URL('../' + f, import.meta.url), 'utf8');

test('edition: the public edition has no sync and no sync answer', async () => {
  assert.equal(pub.EDITION, 'public');
  assert.equal(pub.SyncSettings(), null);
  assert.equal(await pub.useCloudSync({ hydrated: true, snapshot: () => null, apply: () => {}, changeToken: 1 }).syncNow(), null);
  assert.equal(pub.EDITION_FAQ.length, 0);
  assert.doesNotMatch(read('src/edition.public.ts'), /lib\/sync|SyncSettings'|useCloudSync'/);
  assert.doesNotMatch(read('src/components/FaqView.tsx'), /sync to your private repo|How does cloud sync work/);
});

test('edition: app picks sync parts only through @edition, public by default', () => {
  assert.match(read('src/App.tsx'), /import \{ useCloudSync \} from '@edition';/);
  assert.match(read('src/components/SettingsView.tsx'), /import \{ SyncSettings \} from '@edition';/);
  for (const f of ['src/App.tsx', 'src/components/SettingsView.tsx', 'src/components/FaqView.tsx', 'src/components/FeedsView.tsx']) {
    assert.doesNotMatch(read(f), /lib\/sync|hooks\/useCloudSync|\.\/SyncSettings/, f);
  }
  for (const f of ['vite.config.ts', 'vite.android.config.ts']) {
    assert.match(read(f), /process\.env\.FD_EDITION === 'private' \? 'src\/edition\.private\.ts' : 'src\/edition\.public\.ts'/, f);
  }
});