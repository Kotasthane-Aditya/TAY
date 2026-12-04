#!/usr/bin/env node
// i18n tooling shared by the web and Android apps.
//   node i18n/tools.mjs extract           regenerate catalog/en.json from every t()/tr() call in the code
//   node i18n/tools.mjs check [--strict]  coverage + placeholder/plural validation of every language
//   node i18n/tools.mjs server-messages  collect the backend's English messages into server-messages.json
//   node i18n/tools.mjs todo <code> [n]  write the next n untranslated strings to work/<code>.todo.json
//   node i18n/tools.mjs merge <code>      validate and merge work/<code>.done.json into catalog/<code>.json
//   node i18n/tools.mjs sync              copy languages.json and catalog/*.json into the web and Android apps
// Keys are the English source text ("natural keys"). Values are translations. Placeholders are {name}; plurals use a small
// ICU subset: "{count, plural, one {# task} other {# tasks}}".
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const I18N = path.join(ROOT, 'i18n');
const CATALOG = path.join(I18N, 'catalog');
const WEB_SRC = path.join(ROOT, 'web/src');
const ANDROID_SRC = path.join(ROOT, 'android/app/src/main/java');
const WEB_OUT = path.join(ROOT, 'web/src/i18n/locales');
const ANDROID_OUT = path.join(ROOT, 'android/app/src/main/assets/i18n');

export const readJson = (p) => JSON.parse(fs.readFileSync(p, 'utf8'));
export const registry = () => readJson(path.join(I18N, 'languages.json'));

function* walk(dir, exts) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) { if (e.name === 'node_modules' || e.name === 'build') continue; yield* walk(p, exts); }
    else if (exts.some((x) => e.name.endsWith(x))) yield p;
  }
}

// ---- literal decoding -------------------------------------------------------------------------------------------------
export function unescapeJs(body) {
  return body.replace(/\\(u\{[0-9a-fA-F]+\}|u[0-9a-fA-F]{4}|x[0-9a-fA-F]{2}|[\s\S])/g, (_, c) => {
    if (c[0] === 'u') return String.fromCodePoint(parseInt(c.startsWith('u{') ? c.slice(2, -1) : c.slice(1), 16));
    if (c[0] === 'x') return String.fromCharCode(parseInt(c.slice(1), 16));
    return { n: '\n', t: '\t', r: '\r', b: '\b', f: '\f', 0: '\0' }[c] ?? c;
  });
}
export const unescapeKotlin = (body) => body.replace(/\\(u[0-9a-fA-F]{4}|[\s\S])/g, (_, c) => (c[0] === 'u' && c.length === 5 ? String.fromCharCode(parseInt(c.slice(1), 16)) : { n: '\n', t: '\t', r: '\r', b: '\b' }[c] ?? c));

// ---- extraction -------------------------------------------------------------------------------------------------------
const WEB_CALL = /(?<![\w.$])(?:t|tx|tr|pdfT)\(\s*(['"`])((?:\\[\s\S]|(?!\1)[^\\])*)\1/g;
const KT_CALL = /(?<![\w.])(?:tr|trk|I18n\.t)\(\s*"((?:\\[\s\S]|[^"\\])*)"/g;

export function extractFromSource(src, platform) {
  const keys = []; const problems = [];
  if (platform === 'web') {
    for (const m of src.matchAll(WEB_CALL)) {
      if (m[1] === '`' && m[2].includes('${')) { problems.push(`template literal with \${} used as a key: ${m[2].slice(0, 60)}`); continue; }
      keys.push(unescapeJs(m[2]));
    }
  } else {
    for (const m of src.matchAll(KT_CALL)) {
      if (/(?<!\\)\$[{A-Za-z]/.test(m[1])) { problems.push(`Kotlin interpolation ($) used as a key: ${m[1].slice(0, 60)}`); continue; }
      keys.push(unescapeKotlin(m[1]));
    }
  }
  return { keys, problems };
}

export function extractAll() {
  const found = new Map(); const problems = [];
  const add = (key, file) => { if (!found.has(key)) found.set(key, new Set()); found.get(key).add(path.relative(ROOT, file)); };
  for (const f of walk(WEB_SRC, ['.ts', '.tsx'])) {
    if (f.includes(`${path.sep}i18n${path.sep}`) || /\.test\.tsx?$/.test(f)) continue;
    const r = extractFromSource(fs.readFileSync(f, 'utf8'), 'web');
    r.keys.forEach((k) => add(k, f)); r.problems.forEach((p) => problems.push(`${path.relative(ROOT, f)}: ${p}`));
  }
  for (const f of walk(ANDROID_SRC, ['.kt'])) {
    if (f.includes(`${path.sep}core${path.sep}i18n${path.sep}`)) continue;
    const r = extractFromSource(fs.readFileSync(f, 'utf8'), 'android');
    r.keys.forEach((k) => add(k, f)); r.problems.forEach((p) => problems.push(`${path.relative(ROOT, f)}: ${p}`));
  }
  return { found, problems };
}

const sortedObject = (o) => Object.fromEntries(Object.keys(o).sort((a, b) => a.localeCompare(b, 'en')).map((k) => [k, o[k]]));

// ---- placeholder / plural validation ----------------------------------------------------------------------------------
export function placeholders(s) {
  // Structural parse (same rules as the apps): {name} placeholders, and plural blocks "{count, plural, one {…} other {…}}" whose
  // branch BODIES may be plain words (a body like "{Person}" is text, not a placeholder).
  const vars = new Set(); const cats = new Set(); let hashes = 0;
  const closing = (str, open) => { let d = 0; for (let i = open; i < str.length; i++) { if (str[i] === '{') d++; else if (str[i] === '}' && --d === 0) return i; } return -1; };
  const walk = (str) => {
    for (let i = 0; i < str.length; i++) {
      if (str[i] !== '{') { if (str[i] === '#') hashes++; continue; }
      const head = /^\{\s*(\w+)\s*,\s*plural\s*,/.exec(str.slice(i));
      const end = closing(str, i);
      if (head && end > 0) {
        vars.add(head[1]);
        let p = i + head[0].length;
        while (p < end) {
          while (p < end && /\s/.test(str[p])) p++;
          const sel = /^[=\w]+/.exec(str.slice(p, end)); if (!sel) break;
          cats.add(sel[0].startsWith('=') ? sel[0] : sel[0]); p += sel[0].length;
          while (p < end && /\s/.test(str[p])) p++;
          if (str[p] !== '{') break;
          const close = closing(str, p); if (close < 0 || close > end) break;
          walk(str.slice(p + 1, close)); p = close + 1;
        }
        i = end; continue;
      }
      const m = /^\{(\w+)\}/.exec(str.slice(i));
      if (m) { vars.add(m[1]); i += m[0].length - 1; }
    }
  };
  walk(s);
  return { vars: [...vars].sort(), cats: [...cats].sort(), hashes };
}
export function balancedBraces(s) { let d = 0; for (const ch of s) { if (ch === '{') d++; else if (ch === '}') { d--; if (d < 0) return false; } } return d === 0; }

export function validateEntry(key, value) {
  const errs = [];
  if (typeof value !== 'string' || value.trim() === '') return ['empty'];
  if (!balancedBraces(value)) errs.push('unbalanced braces');
  const a = placeholders(key); const b = placeholders(value);
  if (a.vars.join() !== b.vars.join()) errs.push(`placeholders differ: source {${a.vars}} vs {${b.vars}}`);
  if (a.cats.length && !b.cats.includes('other')) errs.push('plural without an "other" form');
  if (a.cats.length && !b.cats.length) errs.push('plural structure lost');
  return errs;
}


// ---- backend messages -------------------------------------------------------------------------------------------------------
// The API returns English validation/error messages that the apps show in forms and toasts. They are collected here so they live in
// the same catalogs; the clients call t(message) when displaying them (unknown/dynamic messages simply stay English).
export function extractServerMessages() {
  const out = new Set();
  const dir = path.join(ROOT, 'backend/src');
  const add = (m) => { const x = m.trim(); if (x.length >= 6 && /^[A-Z]/.test(x) && /[a-z]{3}/.test(x) && !/[${}]|\\|^[A-Z_]+$/.test(x) && !/^(Select|INSERT|UPDATE|DELETE|SELECT|FROM|WHERE)\b/.test(x)) out.add(x); };
  for (const f of walk(dir, ['.js'])) {
    if (/[\\/](stt|ai)[\\/]|routes[\\/](speech|ai)\.js$/.test(f)) continue; // the AI voice assistant is out of scope
    const src = fs.readFileSync(f, 'utf8');
    for (const re of [
      /fail\(\s*\d+\s*,\s*'[A-Z_]+'\s*,\s*'((?:\\.|[^'\\])*)'/g,        // fail(422, 'CODE', 'message')
      /\b(?:forbidden|requireBusiness|requirePermission)\(\s*'((?:\\.|[^'\\])*)'/g,
      /&&\s*'((?:\\.|[^'\\])*)'/g, /\?\s*'((?:\\.|[^'\\])*)'\s*:/g,                    // validate({ field: cond && 'message' })
      /\.(?:min|max|gt|gte|lt|lte|regex|email|length|int|finite|nonempty)\([^()]*?,\s*'((?:\\.|[^'\\])*)'\)/g, // zod
      /\.refine\([^]*?,\s*'((?:\\.|[^'\\])*)'\)/g,
      /(?:message|required_error|invalid_type_error)\s*:\s*'((?:\\.|[^'\\])*)'/g,
      /(?:AMOUNT_MSG|[A-Z_]*MSG)\s*=\s*'((?:\\.|[^'\\])*)'/g,
    ]) for (const m of src.matchAll(re)) add(unescapeJs(m[1]));
  }
  return [...out].sort((a, b) => a.localeCompare(b, 'en'));
}
function cmdServerMessages() {
  const list = extractServerMessages();
  fs.writeFileSync(path.join(I18N, 'server-messages.json'), JSON.stringify(list, null, 2) + '\n');
  console.log(`server-messages.json: ${list.length} backend messages`);
  return 0;
}


// ---- translation workflow ---------------------------------------------------------------------------------------------------
const WORK = path.join(I18N, 'work');
const catalogOf = (code) => { const p = path.join(CATALOG, `${code}.json`); return fs.existsSync(p) ? readJson(p) : {}; };
/** The next batch of strings that still need a (valid) translation: writes work/<code>.todo.json = { "English": "" }. */
function cmdTodo(code, size) {
  const en = readJson(path.join(CATALOG, 'en.json')); const cat = catalogOf(code);
  const missing = Object.keys(en).filter((k) => !(k in cat) || validateEntry(k, cat[k]).length);
  fs.mkdirSync(WORK, { recursive: true });
  const batch = missing.slice(0, size);
  fs.writeFileSync(path.join(WORK, `${code}.todo.json`), JSON.stringify(Object.fromEntries(batch.map((k) => [k, ''])), null, 2) + '\n');
  console.log(`${code}: ${missing.length} strings still to translate; wrote ${batch.length} to i18n/work/${code}.todo.json`);
  return 0;
}
/** Merges work/<code>.done.json ({ "English": "translation" }) into catalog/<code>.json; entries that fail validation are rejected and listed. */
function cmdMerge(code) {
  const donePath = path.join(WORK, `${code}.done.json`);
  if (!fs.existsSync(donePath)) { console.log('no done file'); return 1; }
  const en = readJson(path.join(CATALOG, 'en.json')); const done = readJson(donePath); const cat = catalogOf(code);
  let ok = 0; const bad = [];
  for (const [k, v] of Object.entries(done)) {
    if (!(k in en)) { bad.push([k, 'not an English source string']); continue; }
    const errs = validateEntry(k, v); if (errs.length) { bad.push([k, errs.join('; ')]); continue; }
    cat[k] = v; ok++;
  }
  fs.writeFileSync(path.join(CATALOG, `${code}.json`), JSON.stringify(sortedObject(cat), null, 2) + '\n');
  console.log(`${code}: merged ${ok}, rejected ${bad.length}`);
  bad.slice(0, 15).forEach(([k, e]) => console.log('  rejected', JSON.stringify(k).slice(0, 60), '->', e));
  fs.rmSync(donePath);
  return 0;
}

// ---- commands ---------------------------------------------------------------------------------------------------------
function cmdExtract() {
  const { found, problems } = extractAll();
  const serverPath = path.join(I18N, 'server-messages.json');
  const server = fs.existsSync(serverPath) ? readJson(serverPath) : [];
  const en = sortedObject(Object.fromEntries([...new Set([...found.keys(), ...server])].map((k) => [k, k])));
  fs.mkdirSync(CATALOG, { recursive: true });
  fs.writeFileSync(path.join(CATALOG, 'en.json'), JSON.stringify(en, null, 2) + '\n');
  console.log(`en.json: ${Object.keys(en).length} strings extracted`);
  problems.forEach((p) => console.log('PROBLEM', p));
  return problems.length ? 1 : 0;
}

function cmdCheck(strict) {
  const reg = registry().languages; const { found, problems } = extractAll();
  let bad = problems.length; problems.forEach((p) => console.log('PROBLEM', p));
  const enPath = path.join(CATALOG, 'en.json');
  const en = fs.existsSync(enPath) ? readJson(enPath) : {};
  const serverPath = path.join(I18N, 'server-messages.json');
  const used = new Set([...found.keys(), ...(fs.existsSync(serverPath) ? readJson(serverPath) : [])]);
  const missingInEn = [...used].filter((k) => !(k in en)); const staleInEn = Object.keys(en).filter((k) => !used.has(k));
  console.log(`code uses ${used.size} strings; en.json has ${Object.keys(en).length}`);
  if (missingInEn.length) { bad++; console.log(`ERROR ${missingInEn.length} string(s) used in code are missing from en.json (run: node i18n/tools.mjs extract)`); missingInEn.slice(0, 10).forEach((k) => console.log('   ', JSON.stringify(k))); }
  if (staleInEn.length) console.log(`note: ${staleInEn.length} string(s) in en.json are no longer used by the code (run extract to drop them)`);
  const backend = fs.readFileSync(path.join(ROOT, 'backend/src/lib/ui-languages.js'), 'utf8');
  const backendCodes = [...backend.matchAll(/code: '([a-z]+)'/g)].map((m) => m[1]);
  if (backendCodes.join() !== reg.map((l) => l.code).join()) { bad++; console.log('ERROR backend/src/lib/ui-languages.js codes differ from i18n/languages.json'); }
  const total = Object.keys(en).length;
  console.log('\nlang  status    translated   missing  invalid  same-as-English');
  for (const l of reg) {
    if (l.code === 'en') continue;
    const p = path.join(CATALOG, `${l.code}.json`);
    const cat = fs.existsSync(p) ? readJson(p) : {};
    let done = 0, invalid = 0, same = 0; const examples = [];
    for (const k of Object.keys(en)) {
      if (!(k in cat)) continue;
      const errs = validateEntry(k, cat[k]);
      if (errs.length) { invalid++; if (examples.length < 3) examples.push(`${JSON.stringify(k).slice(0, 50)} -> ${errs.join('; ')}`); continue; }
      done++;
      if (l.script !== 'Latn' && cat[k] === k && /[A-Za-z]{4,}/.test(k)) same++;
    }
    const extra = Object.keys(cat).filter((k) => !(k in en)).length;
    const missing = total - done - invalid;
    console.log(`${l.code.padEnd(5)} ${l.status.padEnd(9)} ${String(done).padStart(6)}/${total}  ${String(missing).padStart(7)}  ${String(invalid).padStart(7)}  ${String(same).padStart(6)}${extra ? `   (+${extra} unused)` : ''}`);
    examples.forEach((e) => console.log('       invalid:', e));
    if (l.status === 'complete' && (missing > 0 || invalid > 0)) { bad++; }
  }
  if (bad) console.log(`\n${bad} problem group(s)${strict ? ' (strict: failing)' : ''}`);
  return strict && bad ? 1 : 0;
}

function cmdSync() {
  fs.mkdirSync(WEB_OUT, { recursive: true }); fs.mkdirSync(ANDROID_OUT, { recursive: true });
  const reg = registry();
  for (const out of [WEB_OUT, ANDROID_OUT]) {
    for (const f of fs.readdirSync(out)) if (f.endsWith('.json')) fs.rmSync(path.join(out, f));
    fs.writeFileSync(path.join(out, 'languages.json'), JSON.stringify(reg));
    for (const l of reg.languages) {
      if (l.code === 'en') continue; // English is the source text itself: nothing to load
      const p = path.join(CATALOG, `${l.code}.json`);
      const cat = fs.existsSync(p) ? readJson(p) : {};
      fs.writeFileSync(path.join(out, `${l.code}.json`), JSON.stringify(cat));
    }
  }
  console.log(`synced ${reg.languages.length - 1} catalogs to web and Android`);
  return 0;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [cmd, ...rest] = process.argv.slice(2);
  const code = cmd === 'todo' ? cmdTodo(rest[0], Number(rest[1] ?? 150)) : cmd === 'merge' ? cmdMerge(rest[0]) : cmd === 'server-messages' ? cmdServerMessages() : cmd === 'extract' ? cmdExtract() : cmd === 'check' ? cmdCheck(rest.includes('--strict')) : cmd === 'sync' ? cmdSync() : (console.log('usage: extract | check [--strict] | sync'), 2);
  process.exit(code);
}
