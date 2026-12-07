// 1.0.5: on Android, Listen uses the native Kokoro voice (sherpa-onnx, 4 threads) instead of
// the WebView voice on one thread.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { accentOf, createNativeVoice, PIECE_MAX, SHERPA_SPEAKERS, splitPhonemes } from '../src/lib/kokoro/nativeVoice.ts';
import type { NativeVoiceBridge } from '../src/lib/kokoro/nativeVoice.ts';
import { normalizeText, textToPhonemes } from '../src/lib/kokoro/phonemes.ts';
import { STUDIO_VOICES } from '../src/lib/readerEngine.ts';

const read = (f: string) => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');
const tick = () => new Promise((r) => setTimeout(r, 0));
// A WAV is only bytes to the web side; any base64 will do.
const WAV = Buffer.from('RIFF-test').toString('base64');

function fakeBridge() {
  const calls: Array<{ phonemes: string[]; sid: number }> = [];
  const pending: Array<() => void> = [];
  let inits = 0;
  const bridge: NativeVoiceBridge = {
    init: async () => {
      inits++;
      return { loadMs: 1 };
    },
    synthesize: (o) =>
      new Promise((resolve) => {
        calls.push(o);
        pending.push(() => resolve({ wav: WAV }));
      }),
  };
  return { bridge, calls, pending, inits: () => inits };
}

const phon = async (text: string, accent: 'a' | 'b') => `${accent}:${text}`;

// ---------- voices ----------

test('every offline voice in the app has a speaker number in the native model', () => {
  const kokoro = STUDIO_VOICES.filter((v) => v.provider === 'kokoro').map((v) => v.id.slice(7));
  assert.ok(kokoro.length >= 14);
  for (const v of kokoro) assert.equal(typeof SHERPA_SPEAKERS[v], 'number', v);
});

test('speaker numbers are the English Kokoro names in alphabetical order', () => {
  const names = Object.keys(SHERPA_SPEAKERS);
  assert.deepEqual([...names].sort(), names);
  names.forEach((n, i) => assert.equal(SHERPA_SPEAKERS[n], i, n));
  // Known from ReadAloud on the phone.
  assert.equal(SHERPA_SPEAKERS.af_heart, 3);
  assert.equal(SHERPA_SPEAKERS.bf_emma, 21);
  assert.equal(SHERPA_SPEAKERS.bm_lewis, 27);
});

test('UK voices get British phonemes and US voices American ones', () => {
  assert.equal(accentOf('bf_emma'), 'b');
  assert.equal(accentOf('bm_george'), 'b');
  assert.equal(accentOf('af_heart'), 'a');
  assert.equal(accentOf('am_puck'), 'a');
});

// ---------- phonemes ----------

test('text is normalised as kokoro-js does: titles, money, years, times', () => {
  assert.equal(normalizeText('Dr. Smith paid $5.50 in 1984 at 3:05.'), 'Doctor Smith paid 5 dollars and 50 cents in 19 84 at 3 oh 5.');
  assert.equal(normalizeText('Mr. Jones has £1.'), 'Mister Jones has 1 pound.');
  assert.equal(normalizeText('Pages 10-12 (draft)'), 'Pages 10 to 12 «draft»');
});

test('eSpeak output is fixed up for Kokoro, and punctuation is kept', async () => {
  const seen: string[] = [];
  const fake = async (t: string, lang: string) => {
    seen.push(`${lang}|${t}`);
    return [t === 'nine' ? 'nˈaɪnti' : 'rʲxɬ'];
  };
  assert.equal(await textToPhonemes('word, word.', 'b', fake), 'ɹjkl, ɹjkl.');
  assert.deepEqual(seen, ['en|word', 'en|word']);
  assert.equal(await textToPhonemes('nine', 'a', fake), 'nˈaɪndi');
  assert.equal(await textToPhonemes('nine', 'b', fake), 'nˈaɪnti');
});

test('real eSpeak gives Kokoro phonemes for both accents', async () => {
  const us = await textToPhonemes('Hello world.', 'a');
  const uk = await textToPhonemes('Hello world.', 'b');
  // "Hello" is həlˈoʊ in American English and həlˈəʊ in British English.
  assert.equal(us, 'həlˈoʊ wˈɜːld.');
  assert.match(uk, /^həlˈəʊ w.*ld\.$/);
});

test('long phoneme runs are split into pieces the model accepts, at a pause or space', () => {
  const sentence = 'ðɪs ɪz ə lˈɒŋ sˈɛntəns, wɪð ə pˈɔːz. ';
  const long = sentence.repeat(40);
  const pieces = splitPhonemes(long);
  assert.ok(pieces.length >= 3);
  for (const p of pieces) assert.ok([...p].length <= PIECE_MAX, `${[...p].length}`);
  assert.equal(pieces.join(' ').replace(/\s+/g, ' '), long.trim().replace(/\s+/g, ' '));
  // Pieces end at a pause when one is near.
  for (const p of pieces.slice(0, -1)) assert.match(p, /[.,]$/);
  assert.deepEqual(splitPhonemes('  short  '), ['short']);
  assert.deepEqual(splitPhonemes('   '), []);
  // No space at all: hard cut, nothing lost.
  const solid = 'a'.repeat(PIECE_MAX * 2 + 5);
  assert.equal(splitPhonemes(solid).join(''), solid);
});

// ---------- queue ----------

test('native voice: one clip at a time, in the order asked, with the right speaker', async () => {
  const f = fakeBridge();
  const v = createNativeVoice(f.bridge, phon);
  const a = v.speak('first', 'af_heart');
  const b = v.speak('second', 'bf_emma');
  await tick();
  await tick();
  assert.equal(f.calls.length, 1);
  assert.deepEqual(f.calls[0], { phonemes: ['a:first'], sid: 3 });
  assert.deepEqual(v.queueState(), { waiting: 1, running: true });
  f.pending.shift()!();
  const blob = await a;
  assert.equal(blob.type, 'audio/wav');
  assert.equal(Buffer.from(await blob.arrayBuffer()).toString(), 'RIFF-test');
  await tick();
  await tick();
  assert.equal(f.calls.length, 2);
  assert.deepEqual(f.calls[1], { phonemes: ['b:second'], sid: 21 });
  f.pending.shift()!();
  await b;
  assert.equal(f.inits(), 1, 'the model loads once');
});

test('native voice: a stopped request is dropped before it reaches the voice', async () => {
  const f = fakeBridge();
  const v = createNativeVoice(f.bridge, phon);
  const first = v.speak('first', 'af_heart');
  const ctrl = new AbortController();
  const second = v.speak('second', 'af_heart', ctrl.signal);
  const third = v.speak('third', 'af_heart');
  await tick();
  ctrl.abort();
  await assert.rejects(second, { name: 'AbortError' });
  // Stopping takes the request out of the queue at once.
  assert.deepEqual(v.queueState(), { waiting: 1, running: true });
  f.pending.shift()!();
  await first;
  await tick();
  await tick();
  assert.deepEqual(
    f.calls.map((c) => c.phonemes[0]),
    ['a:first', 'a:third'],
  );
  f.pending.shift()!();
  await third;
  const done = new AbortController();
  done.abort();
  await assert.rejects(v.speak('x', 'af_heart', done.signal), { name: 'AbortError' });
});

test('native voice: an unknown voice or a failed load is an error, so Listen falls back', async () => {
  const f = fakeBridge();
  const v = createNativeVoice(f.bridge, phon);
  await assert.rejects(v.speak('x', 'zz_nobody'), /not in the offline voice model/);
  let tries = 0;
  const broken = createNativeVoice(
    {
      init: async () => {
        tries++;
        throw new Error('no model');
      },
      synthesize: async () => ({ wav: WAV }),
    },
    phon,
  );
  await assert.rejects(broken.speak('x', 'af_heart'), /no model/);
  await assert.rejects(broken.speak('y', 'af_heart'), /no model/);
  assert.equal(tries, 2, 'a failed load is tried again next time');
  // Readers that get an error switch to the device voice.
  assert.match(read('src/lib/readAloud.ts'), /useStudio = false;[\s\S]*Using your device voice/);
});

test('native voice: warm-up loads the model and makes one short clip', async () => {
  const f = fakeBridge();
  const v = createNativeVoice(f.bridge, phon);
  const w = v.warm();
  await tick();
  await tick();
  await tick();
  assert.equal(f.inits(), 1);
  assert.deepEqual(f.calls[0], { phonemes: ['a:Ready.'], sid: 3 });
  f.pending.shift()!();
  await w;
});

// ---------- wiring ----------

test('Android routes the offline voice to the native plugin; Windows keeps the web voice', () => {
  const client = read('src/lib/kokoro/kokoroClient.ts');
  assert.match(client, /Capacitor\.getPlatform\(\) === 'android'/);
  assert.match(client, /registerPlugin<NativeVoiceBridge>\('NativeVoice'\)/);
  for (const fn of ['kokoroSpeak', 'kokoroWarm', 'kokoroQueueState']) {
    const body = client.slice(client.indexOf(`export function ${fn}`));
    assert.match(body.slice(0, 200), /const n = nativeVoice\(\);\s*if \(n\) return n\./, fn);
  }
  const main = read('android/app/src/main/java/uk/cybertecpro/frameworkdistiller/MainActivity.java');
  assert.match(main, /registerPlugin\(NativeVoicePlugin\.class\)/);
  const plugin = read('android/app/src/main/java/uk/cybertecpro/frameworkdistiller/NativeVoicePlugin.java');
  assert.match(plugin, /@CapacitorPlugin\(name = "NativeVoice"\)/);
  assert.match(plugin, /THREADS = 4/);
  assert.match(plugin, /DIR = "kokoro-native"/);
});

test('a native crash while loading turns the voice off for this install instead of crash-looping', () => {
  const plugin = read('android/app/src/main/java/uk/cybertecpro/frameworkdistiller/NativeVoicePlugin.java');
  const load = plugin.slice(plugin.indexOf('private void loadModel()'));
  const refuse = load.indexOf('it stopped the app the last time it loaded');
  const mark = load.indexOf('Files.write(marker.toPath()');
  const native = load.indexOf('OfflineTts.kokoro(');
  const probe = load.indexOf('generateFromPhonemes(');
  const clear = load.indexOf('marker.delete()');
  assert.ok(refuse > 0 && refuse < mark, 'a marker left by a crash is checked first');
  assert.ok(mark < native && native < probe && probe < clear, 'the marker covers the native load and the first clip');
  assert.match(load, /finally \{\s*marker\.delete\(\);/);
});

test('the Android build leaves out the web voice and stores the native model uncompressed', () => {
  assert.match(read('vite.android.config.ts'), /rmSync\(path\.join\(outDir, 'kokoro'\)/);
  assert.match(read('android/app/build.gradle'), /noCompress 'onnx', 'bin'/);
  assert.match(read('android/native-voice.sh'), /402c3628712668fb5eb8cc838add6a8f62caffd69ccc53af75384dde1e2142ec/);
});
