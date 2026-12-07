// Review of 1.0.1, finding 6: a long sentence is spoken in full (no 1,380-character cut),
// and the reader and the Listen buttons never speak at the same time.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { chunkForSpeech, claimSpeech, registerSpeechPlayer, TTS_MAX_CHARS } from '../src/lib/speechChunks.ts';

const words = (s: string) => s.replace(/\s+/g, ' ').trim();

test('a 2,404-character sentence is spoken in full, ending included', () => {
  const clause = 'the analyst reviews each firewall change against the approved request, ';
  let sentence = '';
  while (sentence.length < 2390) sentence += clause;
  sentence = `${sentence}and finally signs the record ENDMARK.`;
  sentence = sentence.slice(0, 2404 - 'ENDMARK.'.length - 1) + ' ENDMARK.';
  assert.equal(sentence.length, 2404);
  for (const max of [320, 600, 5000]) {
    const parts = chunkForSpeech(sentence, max);
    assert.ok(parts.length > 1, `split at max ${max}`);
    assert.ok(parts.every((p) => p.length <= Math.min(max, TTS_MAX_CHARS)), 'every chunk fits one speech request');
    assert.equal(words(parts.join(' ')), words(sentence), 'nothing lost');
    assert.ok(parts[parts.length - 1].endsWith('ENDMARK.'));
  }
});

test('a word longer than the limit is hard-wrapped without loss', () => {
  const blob = 'x'.repeat(1000);
  const parts = chunkForSpeech(`Hash ${blob} done.`, 320);
  assert.equal(parts.join('').replace(/\s+/g, ''), `Hash${blob}done.`);
});

test('starting one player stops the other', () => {
  const stopped: string[] = [];
  const offA = registerSpeechPlayer('reader', () => stopped.push('reader'));
  const offB = registerSpeechPlayer('listen', () => stopped.push('listen'));
  claimSpeech('listen');
  assert.deepEqual(stopped, ['reader']);
  claimSpeech('reader');
  assert.deepEqual(stopped, ['reader', 'listen']);
  offA();
  offB();
  claimSpeech('reader');
  assert.equal(stopped.length, 2, 'unregistered players are not called');
});
