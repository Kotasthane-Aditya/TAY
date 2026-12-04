import assert from 'node:assert/strict';
import test from 'node:test';
import { extractFromSource, placeholders, validateEntry } from './tools.mjs';

test('web extraction finds t() and tx() keys, decodes escapes, ignores method calls and templates with ${}', () => {
  const src = `
    const a = t('Save changes'); const b = t("Don\\u2019t panic"); const c = tx('Tasks');
    const d = t('It\\'s {name}', { name }); x.t('not a key'); const e = t(\`Plain template\`); const f = t(\`Hi \${name}\`);
    const g = useT(); const h = format('nope');`;
  const r = extractFromSource(src, 'web');
  assert.deepEqual(r.keys.sort(), ["Don\u2019t panic", "It's {name}", 'Plain template', 'Save changes', 'Tasks']);
  assert.equal(r.problems.length, 1);
});

test('android extraction finds tr(), trk() and I18n.t() literals and rejects interpolation', () => {
  const src = `Text(tr("Search tasks")); val m = I18n.t("Saved \\"{name}\\""); val x = trk("Tasks"); Text("plain literal"); tr("Hi $name"); foo.tr("nope")`;
  const r = extractFromSource(src, 'android');
  assert.deepEqual(r.keys.sort(), ['Saved "{name}"', 'Search tasks', 'Tasks']);
  assert.equal(r.problems.length, 1);
});

test('placeholder and plural validation', () => {
  assert.deepEqual(placeholders('{n} of {total}').vars, ['n', 'total']);
  const plural = '{count, plural, one {# task} other {# tasks}}';
  assert.deepEqual(placeholders(plural).cats, ['one', 'other']);
  assert.deepEqual(validateEntry('Hello {name}', 'नमस्ते {name}'), []);
  assert.match(validateEntry('Hello {name}', 'नमस्ते {नाम}')[0], /placeholders differ/);
  assert.equal(validateEntry('Hello', '')[0], 'empty');
  assert.deepEqual(validateEntry(plural, '{count, plural, one {# कार्य} other {# कार्य}}'), []);
  assert.match(validateEntry(plural, '{count} कार्य')[0], /differ|plural/);
  assert.match(validateEntry('Hi {a}', 'हाय {a')[0], /unbalanced/);
});

test('plural branches that are plain words are text, not placeholders', () => {
  const key = '{count, plural, one {Person} other {People}}';
  assert.deepEqual(placeholders(key).vars, ['count']);
  assert.deepEqual(validateEntry(key, '{count, plural, one {વ્યક્તિ} other {લોકો}}'), []);
  assert.match(validateEntry(key, '{total, plural, one {વ્યક્તિ} other {લોકો}}')[0], /placeholders differ/);
  assert.deepEqual(placeholders('{count, plural, one {# of {total}} other {# of {total}}} done').vars, ['count', 'total']);
  assert.deepEqual(validateEntry('{n, plural, one {a {x}} other {b {x}}}', '{n, plural, one {अ {x}} other {ब {x}}}'), []);
});
