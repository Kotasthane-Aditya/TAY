#!/usr/bin/env node
// Converts hard-coded English UI text in the Android app to tr("…") calls (core/i18n/I18n.kt).
//   node i18n/codemod-android.mjs [--dry] [--report] [--audit] [files or folders]
// Only text in clear UI call sites (Text(...), label =/title = …, Option(value, "Label"), messenger.success(...)) and only
// inside function bodies (property initialisers / enum entries / top-level vals are evaluated once, so they are LISTED instead).
//   "Hello"            -> tr("Hello")
//   "Hi $name"         -> tr("Hi {name}", "name" to name)       (simple expressions only)
// --audit lists every remaining capitalised English literal that was not converted.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SRC = path.join(ROOT, 'android/app/src/main/java/co/tay/app');
const exclude = JSON.parse(fs.readFileSync(path.join(ROOT, 'i18n/exclude.json'), 'utf8')).android;

const NAMED = ['label', 'title', 'subtitle', 'placeholder', 'hint', 'body', 'description', 'contentDescription', 'message', 'text', 'supportingText', 'sheetTitle', 'emptyText', 'confirmLabel', 'cancelLabel', 'actionLabel', 'error', 'helper', 'caption', 'summary', 'headline', 'subhead'];
const POSITIONAL_FIRST = ['Text', 'TayButton', 'TayBadge', 'InfoBanner', 'SectionTitle', 'CardHeader', 'ScreenScaffold', 'EmptyState', 'ErrorState', 'TayTextButton', 'StatusPill', 'SettingsCard', 'LegalSection', 'Banner', 'Chip', 'TayChip', 'FieldFrame', 'PlainText'];
const NAMED_RE = new RegExp(`\\b(?:${NAMED.join('|')})\\s*=\\s*$`);
const POS_RE = new RegExp(`\\b(?:${POSITIONAL_FIRST.join('|')})\\(\\s*(?:text\\s*=\\s*)?$`);
const OPTION_RE = /\bOption\(\s*[^,()]+(?:\([^)]*\))?[^,()]*,\s*$/;
const MESSENGER_RE = /\bmessenger\.(?:success|error|info|warning)\(\s*$/;
const MESSENGER_2ND_RE = /\bmessenger\.(?:success|error|info|warning)\(\s*(?:"(?:\\.|[^"\\])*"|[\w.()]+)\s*,\s*$/;

export function looksLikeUi(s) {
  const t = s.replace(/\s+/g, ' ').trim();
  if (t.length < 2 || !/\p{L}{2,}/u.test(t)) return false;
  if (/^(https?:|\/|#|\.|@|[\w.-]+@[\w.-]+\.\w+$|[\w-]+\.(png|svg|jpg|json|css|kt|xml)$|[#\d.]+(dp|sp|px|%|ms|s)?$)/i.test(t)) return false;
  if (/^[a-z0-9_.:\/-]+$/.test(t)) return false;
  if (/^[a-z]+([A-Z][a-z0-9]*)+$/.test(t)) return false;
  if (/^[A-Z0-9_]+$/.test(t)) return false;
  if (!/\s/.test(t) && !/^\p{Lu}/u.test(t)) return false;
  if (/^%[\d$]*[sdf]/.test(t)) return false;
  return true;
}

/** All plain string literals with their offsets; skips comments, chars and raw strings. */
function literals(src) {
  const out = []; let i = 0; const n = src.length;
  while (i < n) {
    const c = src[i];
    if (c === '/' && src[i + 1] === '/') { while (i < n && src[i] !== '\n') i++; continue; }
    if (c === '/' && src[i + 1] === '*') { const e = src.indexOf('*/', i + 2); i = e < 0 ? n : e + 2; continue; }
    if (c === '"' && src.startsWith('"""', i)) { const e = src.indexOf('"""', i + 3); i = e < 0 ? n : e + 3; continue; }
    if (c === "'") { i++; while (i < n && src[i] !== "'") { if (src[i] === '\\') i++; i++; } i++; continue; }
    if (c === '"') {
      const start = i; i++; let depth = 0; let ok = true;
      while (i < n) {
        if (src[i] === '\\') { i += 2; continue; }
        if (depth === 0 && src[i] === '"') break;
        if (src[i] === '$' && src[i + 1] === '{') { depth++; i += 2; continue; }
        if (depth > 0 && src[i] === '{') depth++;
        else if (depth > 0 && src[i] === '}') depth--;
        else if (depth > 0 && src[i] === '"') { ok = false; }
        if (src[i] === '\n' && depth === 0) { ok = false; break; }
        i++;
      }
      out.push({ start, end: i + 1, body: src.slice(start + 1, i), ok });
      i++; continue;
    }
    i++;
  }
  return out;
}

/** For each offset: is it inside a function body (safe: evaluated at call time) rather than a type body / file level? */
function scopeMap(src) {
  const stack = []; const marks = new Map(); // offset -> 'fun'|'type'|'other' of the block opened at that offset
  let stmtStart = 0; let i = 0; const n = src.length;
  const decide = (at) => {
    // The declaration this block belongs to is the LAST keyword before it ("data class A(..)\n@Composable fun B(..) {" is a fun).
    const head = src.slice(stmtStart, at);
    const all = [...head.matchAll(/\b(fun|class|object|interface)\b/g)];
    const last = all[all.length - 1]?.[1];
    if (last === 'fun') return 'fun';
    if (last) return 'type';
    return 'other';
  };
  const lits = literals(src); let li = 0;
  const kinds = new Array(0);
  void kinds;
  const safeAt = new Map();
  for (const l of lits) {
    // advance scanning up to l.start tracking braces (ignoring those inside strings via literal ranges)
    while (i < l.start) {
      const c = src[i];
      if (c === '/' && src[i + 1] === '/') { while (i < n && src[i] !== '\n') i++; continue; }
      if (c === '/' && src[i + 1] === '*') { const e = src.indexOf('*/', i + 2); i = e < 0 ? n : e + 2; continue; }
      if (c === '"') { const lit = lits.find((x) => x.start === i); i = lit ? lit.end : i + 1; continue; }
      if (c === "'") { i++; while (i < n && src[i] !== "'") { if (src[i] === '\\') i++; i++; } i++; continue; }
      if (c === '{') { stack.push(decide(i)); stmtStart = i + 1; }
      else if (c === '}') { stack.pop(); stmtStart = i + 1; }
      else if (c === '\n') { /* statements often continue on the next line; keep stmtStart until ; or brace */ }
      else if (c === ';') stmtStart = i + 1;
      i++;
    }
    let kind = 'file';
    for (let k = stack.length - 1; k >= 0; k--) if (stack[k] !== 'other') { kind = stack[k]; break; }
    safeAt.set(l.start, kind === 'fun');
    li++;
  }
  void li; void marks;
  return safeAt;
}

const escKt = (s) => s;
function templateToKey(body) {
  const vars = []; const used = new Set(); let key = ''; let i = 0;
  while (i < body.length) {
    if (body[i] === '\\') { key += body.slice(i, i + 2); i += 2; continue; }
    if (body[i] === '$' && body[i + 1] === '{') {
      let d = 1; let j = i + 2; while (j < body.length && d > 0) { if (body[j] === '{') d++; else if (body[j] === '}') d--; j++; }
      const expr = body.slice(i + 2, j - 1).trim();
      if (/[?:]\s|\bif\b|\bwhen\b|"|\{|\}/.test(expr) || /\?:/.test(expr)) return null;
      const m = /([A-Za-z_]\w*)(?:\(\))?\s*$/.exec(expr.replace(/\(.*\)\s*$/, '')) ?? /([A-Za-z_]\w*)\s*$/.exec(expr);
      let base = (m?.[1] ?? 'value').replace(/^(format|fmt|get|to|as)(?=[A-Z])/, ''); base = base.charAt(0).toLowerCase() + base.slice(1) || 'value';
      let name = base; let k = 2; while (used.has(name)) name = base + k++;
      used.add(name); vars.push(`"${name}" to ${expr}`); key += `{${name}}`; i = j; continue;
    }
    if (body[i] === '$' && /[A-Za-z_]/.test(body[i + 1] ?? '')) {
      const m = /^[A-Za-z_]\w*/.exec(body.slice(i + 1)); let name = m[0]; let k = 2; const base = name; while (used.has(name)) name = base + k++;
      used.add(name); vars.push(`"${name}" to ${m[0]}`); key += `{${name}}`; i += 1 + m[0].length; continue;
    }
    if (body[i] === '$') { key += '\\$'; i++; continue; }
    key += body[i]; i++;
  }
  return { key, vars };
}

export function processFile(file, { dry = false, audit = false } = {}) {
  const src = fs.readFileSync(file, 'utf8');
  const rel = path.relative(ROOT, file);
  const lits = literals(src); const safe = scopeMap(src);
  const edits = []; const manual = []; const remaining = [];
  const lineOf = (pos) => src.slice(0, pos).split('\n').length;
  for (const l of lits) {
    if (!l.ok) continue;
    const before = src.slice(Math.max(0, l.start - 140), l.start).replace(/\s+/g, ' ');
    const inCall = NAMED_RE.test(before) || POS_RE.test(before) || OPTION_RE.test(before) || MESSENGER_RE.test(before) || MESSENGER_2ND_RE.test(before);
    const plain = l.body.replace(/\\./g, 'x').replace(/\$\{[^}]*\}|\$\w+/g, 'x');
    if (!/\p{L}{2,}/u.test(plain)) continue;
    const hasTemplate = /\$\{|\$[A-Za-z_]/.test(l.body.replace(/\\\$/g, ''));
    const decoded = l.body;
    if (!inCall) { if (audit && looksLikeUi(plain) && /\s|^\p{Lu}/u.test(plain)) remaining.push(`${rel}:${lineOf(l.start)} ${JSON.stringify(decoded).slice(0, 80)}`); continue; }
    if (/^\s*(?:tr|trk)\(\s*$/.test(before.slice(-6)) || /\b(?:tr|trk|I18n\.t)\(\s*$/.test(before)) continue;
    if (!hasTemplate && !looksLikeUi(plain)) continue;
    if (!safe.get(l.start)) { manual.push(`${rel}:${lineOf(l.start)} outside a function body (initialised once; wire at the place it is shown): ${JSON.stringify(decoded).slice(0, 70)}`); continue; }
    if (hasTemplate) {
      const conv = templateToKey(l.body);
      if (!conv || !looksLikeUi(conv.key.replace(/\{\w+\}/g, ''))) { manual.push(`${rel}:${lineOf(l.start)} template needs a manual plural/expression: ${JSON.stringify(decoded).slice(0, 70)}`); continue; }
      edits.push({ start: l.start, end: l.end, text: `tr("${escKt(conv.key)}"${conv.vars.length ? ', ' + conv.vars.join(', ') : ''})` });
    } else edits.push({ start: l.start, end: l.end, text: `tr("${l.body}")` });
  }
  let out = src;
  for (const e of edits.sort((a, b) => b.start - a.start)) out = out.slice(0, e.start) + e.text + out.slice(e.end);
  if (edits.length && !/import co\.tay\.app\.core\.i18n\.tr\b/.test(out)) {
    const m = [...out.matchAll(/^import .*$/gm)].pop();
    out = m ? out.slice(0, m.index + m[0].length) + '\nimport co.tay.app.core.i18n.tr' + out.slice(m.index + m[0].length) : out.replace(/^(package .*)$/m, '$1\n\nimport co.tay.app.core.i18n.tr');
  }
  if (edits.length && !dry) fs.writeFileSync(file, out);
  return { count: edits.length, manual, remaining };
}

function* kt(p) { const st = fs.statSync(p); if (st.isDirectory()) { for (const e of fs.readdirSync(p)) yield* kt(path.join(p, e)); } else if (p.endsWith('.kt')) yield p; }
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2); const dry = args.includes('--dry'); const audit = args.includes('--audit'); const report = args.includes('--report');
  const targets = args.filter((a) => !a.startsWith('--')).map((a) => path.resolve(a)); let total = 0, files = 0; const manual = []; const remaining = [];
  for (const f of kt(targets.length ? targets[0] : SRC)) {
    if (targets.length > 1 && !targets.some((t) => f.startsWith(t))) continue;
    if (exclude.some((x) => path.relative(SRC, f).startsWith(x))) continue;
    const r = processFile(f, { dry, audit }); total += r.count; if (r.count) files++; manual.push(...r.manual); remaining.push(...r.remaining);
  }
  console.log(`${dry ? '[dry] ' : ''}${total} strings converted in ${files} files; ${manual.length} need manual work${audit ? `; ${remaining.length} other capitalised literals` : ''}`);
  if (report) { fs.writeFileSync(path.join(ROOT, 'i18n/todo-android-manual.txt'), manual.join('\n') + '\n'); if (audit) fs.writeFileSync(path.join(ROOT, 'i18n/todo-android-audit.txt'), remaining.join('\n') + '\n'); }
}
