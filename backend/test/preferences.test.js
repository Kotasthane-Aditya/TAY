import assert from 'node:assert/strict';
import test from 'node:test';
import { isUiLanguage, UI_LANGUAGE_CODES, UI_LANGUAGES } from '../src/lib/ui-languages.js';

test('the 22 interface languages are registered with unique codes', () => {
  assert.equal(UI_LANGUAGE_CODES.length, 22);
  assert.equal(new Set(UI_LANGUAGE_CODES).size, 22);
  for (const c of ['en', 'hi', 'mr', 'gu', 'bn', 'ta', 'te', 'kn', 'ml', 'pa', 'or', 'as', 'ur', 'sa', 'ks', 'kok', 'sd', 'mni', 'br', 'doi', 'sat', 'mai']) assert.ok(isUiLanguage(c), c);
});

test('only valid codes are accepted (never the voice-style locale codes, never junk)', () => {
  for (const bad of ['', 'xx', 'hi-IN', 'en-IN', 'EN', 'hindi', null, undefined, 5, '../etc']) assert.equal(isUiLanguage(bad), false, String(bad));
});

test('right-to-left languages are Urdu, Kashmiri and Sindhi', () => {
  assert.deepEqual(UI_LANGUAGES.filter((l) => l.rtl).map((l) => l.code).sort(), ['ks', 'sd', 'ur']);
});
