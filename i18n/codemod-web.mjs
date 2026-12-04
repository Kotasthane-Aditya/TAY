#!/usr/bin/env node
// Converts hard-coded English UI text in the web app to translation calls, using the TypeScript AST.
//   node i18n/codemod-web.mjs [--dry] [--report] [files or folders under web/src …]
// Safe by construction: only rewrites text that is clearly UI (JSX text, known UI props, UI labels in object literals, text in
// conditional JSX expressions) and only inside React components/hooks; everything else is LISTED, never guessed.
//   inside a component/hook  -> t('English text')   (+ const { t } = useT() and the import are added)
//   module-level constants   -> tx('English text')  (marker; the place that renders it must call t(value): see the report)
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ts = createRequire(import.meta.url)(path.join(ROOT, 'web/node_modules/typescript'));
const SRC = path.join(ROOT, 'web/src');
const exclude = JSON.parse(fs.readFileSync(path.join(ROOT, 'i18n/exclude.json'), 'utf8')).web;

const UI_ATTRS = new Set(['placeholder', 'title', 'aria-label', 'alt', 'label', 'subtitle', 'description', 'hint', 'body', 'helperText', 'emptyText', 'caption', 'tooltip', 'aria-description', 'confirmLabel', 'cancelLabel', 'actionLabel']);
const UI_KEYS = new Set(['label', 'title', 'subtitle', 'body', 'description', 'placeholder', 'hint', 'message', 'text', 'caption', 'tooltip', 'confirmLabel', 'cancelLabel', 'actionLabel', 'emptyText', 'helperText', 'summary']);
const NOT_UI = new Set(['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'JSON', 'CSV', 'PDF', 'OTP', 'INR', 'USD', 'UPI', 'GST', 'API', 'URL', 'ID', 'OK', 'N/A']);

export function looksLikeUi(s) {
  const t = s.replace(/\s+/g, ' ').trim();
  if (t.length < 2 || !/\p{L}{2,}/u.test(t)) return false;
  if (/^(https?:|\/|#|\.|@|[\w.-]+@[\w.-]+\.\w+$|[\w-]+\.(png|svg|jpg|json|css|ts|tsx|js)$|[#\d.]+(px|rem|em|%|ms|s)?$)/i.test(t)) return false;
  if (/^[a-z0-9_.:\/-]+$/.test(t)) return false;           // identifiers, enum values, paths, css classes
  if (/^[a-z]+([A-Z][a-z0-9]*)+$/.test(t)) return false;   // camelCase
  if (/^[A-Z0-9_]+$/.test(t)) return false;                // CONSTANT_CASE
  if (NOT_UI.has(t)) return false;
  if (!/\s/.test(t) && !/^\p{Lu}/u.test(t) && /^[\p{Ll}\p{Lu}'’-]+$/u.test(t)) return false; // single lower-case word = a value
  if (/^[a-z-]+( [a-z-]+)*$/.test(t) && /(^|\s)(flex|grid|px|py|mt|mb|ml|mr|text|bg|border|rounded|w|h|gap|space|items|justify|font|shadow|hover|focus|sm|md|lg):?[\w[\]\/.-]*/.test(t)) return false; // tailwind-ish
  return true;
}

const decodeEntities = (s) => s.replace(/&(amp|lt|gt|quot|apos|nbsp|rsquo|lsquo|ldquo|rdquo|mdash|ndash|hellip|#\d+|#x[0-9a-f]+);/gi, (_, e) => {
  const map = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', rsquo: '’', lsquo: '‘', ldquo: '“', rdquo: '”', mdash: '—', ndash: '–', hellip: '…' };
  if (map[e.toLowerCase()]) return map[e.toLowerCase()];
  return e[1] === 'x' || e[1] === 'X' ? String.fromCodePoint(parseInt(e.slice(2), 16)) : String.fromCodePoint(parseInt(e.slice(1), 10));
});
const q = (s) => `'${s.replace(/\\/g, '\\\\').replace(/'/g, "\\'").replace(/\n/g, '\\n').replace(/\r/g, '')}'`;

function* files(args) {
  const starts = args.length ? args.map((a) => path.resolve(a)) : [SRC];
  function* walk(p) {
    const st = fs.statSync(p);
    if (st.isDirectory()) { for (const e of fs.readdirSync(p)) if (e !== 'node_modules') yield* walk(path.join(p, e)); }
    else if (/\.tsx$/.test(p) && !/\.test\.tsx$/.test(p)) yield p;
  }
  for (const s of starts) yield* walk(s);
}
const isExcluded = (f) => exclude.some((x) => path.relative(SRC, f).startsWith(x));

function fnName(node) {
  if (ts.isFunctionDeclaration(node)) return node.name?.text;
  let p = node.parent;
  while (p && (ts.isParenthesizedExpression(p) || (ts.isCallExpression(p) && ['memo', 'forwardRef', 'observer'].includes(p.expression.text ?? p.expression.name?.text)))) p = p.parent;
  if (p && ts.isVariableDeclaration(p) && ts.isIdentifier(p.name)) return p.name.text;
  if (ts.isFunctionExpression(node) && node.name) return node.name.text;
  return undefined;
}

export function processFile(file, { dry = false } = {}) {
  const text = fs.readFileSync(file, 'utf8');
  const sf = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const edits = []; const skipped = []; const todoRender = [];
  const needsHook = new Set(); let needsGlobalT = false; let needsTx = false;
  const line = (n) => sf.getLineAndCharacterOfPosition(n.getStart(sf)).line + 1;

  /** 'component' | 'hook' | 'helper' | 'module' for the place a node sits in. A function declared inside a component belongs to it. */
  function ownerOf(node) {
    let helper = null;
    for (let p = node.parent; p; p = p.parent) {
      if (ts.isFunctionDeclaration(p) || ts.isArrowFunction(p) || ts.isFunctionExpression(p) || ts.isMethodDeclaration(p)) {
        const name = fnName(p);
        if (!name) continue; // anonymous callback: keep looking outward
        if (/^[A-Z]/.test(name)) return { kind: 'component', fn: p, name };
        if (/^use[A-Z]/.test(name)) return { kind: 'hook', fn: p, name };
        helper ??= { kind: 'helper', fn: p, name }; // may still sit inside a component further out
      }
    }
    return helper ?? { kind: 'module' };
  }
  const inT = (n) => { for (let p = n.parent; p; p = p.parent) if (ts.isCallExpression(p) && ['t', 'tx', 'trk'].includes(p.expression.text)) return true; return false; };

  function replaceWith(node, key) {
    const own = ownerOf(node);
    if (own.kind === 'component' || own.kind === 'hook') { needsHook.add(own.fn); return { start: node.getStart(sf), end: node.end, text: `t(${q(key)})` }; }
    if (own.kind === 'module') { needsTx = true; todoRender.push(`${path.relative(ROOT, file)}:${line(node)} module-level constant ${q(key)}: render it with t(value)`); return { start: node.getStart(sf), end: node.end, text: `tx(${q(key)})` }; }
    skipped.push(`${path.relative(ROOT, file)}:${line(node)} string in helper function ${own.name}(): ${q(key)} (pass t in, or call t at event time)`);
    return null;
  }
  const edit = (e) => { if (e) edits.push(e); };

  /** True when a string literal sits in a "displayed value" position of a JSX expression / UI attribute. */
  function displayedPosition(node) {
    let cur = node;
    for (let p = node.parent; p; cur = p, p = p.parent) {
      if (ts.isParenthesizedExpression(p) || ts.isAsExpression(p) || ts.isNonNullExpression(p)) continue;
      if (ts.isConditionalExpression(p)) { if (p.condition === cur) return false; continue; }
      if (ts.isBinaryExpression(p)) {
        const op = p.operatorToken.kind;
        if (op === ts.SyntaxKind.AmpersandAmpersandToken && p.right === cur) continue;
        if ((op === ts.SyntaxKind.BarBarToken || op === ts.SyntaxKind.QuestionQuestionToken) && p.right === cur) continue;
        return false;
      }
      if (ts.isJsxExpression(p)) return ts.isJsxAttribute(p.parent) ? UI_ATTRS.has(p.parent.name.getText(sf)) : true;
      return false;
    }
    return false;
  }

  /** `Edit ${d.name}` -> { key: 'Edit {name}', vars: 'name: d.name' }; null when an expression is not a plain value (plural idioms etc.). */
  function templateToKey(node) {
    const names = new Set(); let key = decodeEntities(node.head.text); const vars = [];
    let i = 0;
    for (const span of node.templateSpans) {
      const ex = span.expression; let base;
      if (ts.isIdentifier(ex)) base = ex.text;
      else if (ts.isPropertyAccessExpression(ex) && ts.isIdentifier(ex.name)) base = ex.name.text;
      else if (ts.isNonNullExpression(ex) && ts.isPropertyAccessExpression(ex.expression)) base = ex.expression.name.text;
      else if (ts.isCallExpression(ex) && ts.isIdentifier(ex.expression)) base = ex.expression.text.replace(/^(fmt|format|get|to)/, '').replace(/^./, (c) => c.toLowerCase()) || 'value';
      else return null;
      if (ts.isConditionalExpression(ex)) return null;
      let name = base.replace(/[^A-Za-z0-9_]/g, '') || 'value'; let k = 2; while (names.has(name)) name = `${base}${k++}`;
      names.add(name); vars.push(`${name}: ${ex.getText(sf)}`);
      key += `{${name}}` + decodeEntities(span.literal.text); i++;
    }
    if (!/\p{L}{2,}/u.test(key.replace(/\{\w+\}/g, ''))) return null;
    return { key, vars: vars.join(', ') };
  }

  function visit(node) {
    if (ts.isImportDeclaration(node) || ts.isTypeNode(node)) return;
    // JSX text
    if (ts.isJsxText(node) && !node.containsOnlyTriviaWhiteSpaces) {
      const raw = decodeEntities(node.text).replace(/\s+/g, ' ').trim();
      const parent = node.parent;
      if (raw && looksLikeUi(raw) && ts.isJsxElement(parent)) {
        const meaningful = parent.children.filter((c) => !(ts.isJsxText(c) && c.containsOnlyTriviaWhiteSpaces));
        if (meaningful.length === 1) { edit(replaceWith(node, raw) && { start: node.getStart(sf), end: node.end, text: `{t(${q(raw)})}`, hookFrom: node }); }
        else skipped.push(`${path.relative(ROOT, file)}:${line(node)} sentence split by markup/expressions: ${q(raw)}`);
      } else if (raw && looksLikeUi(raw)) skipped.push(`${path.relative(ROOT, file)}:${line(node)} JSX text in fragment: ${q(raw)}`);
    }
    // UI attributes with a plain string
    if (ts.isJsxAttribute(node) && node.initializer && ts.isStringLiteral(node.initializer) && UI_ATTRS.has(node.name.getText(sf))) {
      const v = decodeEntities(node.initializer.text);
      if (looksLikeUi(v)) {
        const own = ownerOf(node);
        if (own.kind === 'component' || own.kind === 'hook') { needsHook.add(own.fn); edits.push({ start: node.initializer.getStart(sf), end: node.initializer.end, text: `{t(${q(v)})}` }); }
        else skipped.push(`${path.relative(ROOT, file)}:${line(node)} attribute outside a component: ${q(v)}`);
      }
    }
    // strings displayed through expressions ({busy ? 'Saving…' : 'Save'})
    if ((ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) && !inT(node) && !(ts.isJsxAttribute(node.parent))) {
      const v = node.text;
      if (looksLikeUi(v) && displayedPosition(node) && !ts.isPropertyAssignment(node.parent)) edit(replaceWith(node, v));
    }
    // UI labels in object literals { label: 'Foo' }
    if (ts.isPropertyAssignment(node) && (ts.isStringLiteral(node.initializer) || ts.isNoSubstitutionTemplateLiteral(node.initializer)) && !inT(node)) {
      const key = ts.isIdentifier(node.name) ? node.name.text : ts.isStringLiteral(node.name) ? node.name.text : '';
      const v = node.initializer.text;
      if (UI_KEYS.has(key) && looksLikeUi(v)) edit(replaceWith(node.initializer, v));
    }
    // template literals in UI positions: simple ones become t('… {name} …', { name }); plural idioms and complex ones are listed
    if (ts.isTemplateExpression(node) && !inT(node) && displayedPosition(node)) {
      const conv = templateToKey(node);
      const own = ownerOf(node);
      if (conv && (own.kind === 'component' || own.kind === 'hook')) {
        needsHook.add(own.fn);
        edits.push({ start: node.getStart(sf), end: node.end, text: `t(${q(conv.key)}${conv.vars ? `, { ${conv.vars} }` : ''})` });
        return;
      }
      skipped.push(`${path.relative(ROOT, file)}:${line(node)} template literal in UI: ${node.getText(sf).slice(0, 70)}`);
    }
    ts.forEachChild(node, visit);
  }
  visit(sf);

  // Only keep edits whose component got a hook (the rest were module-level / skipped).
  const hookInserts = [];
  for (const fn of needsHook) {
    const body = fn.body;
    if (!body) continue;
    if (ts.isBlock(body)) {
      const hasHook = /const\s*\{[^}]*\bt\b[^}]*\}\s*=\s*useT\(\)/.test(body.getText(sf));
      if (!hasHook) hookInserts.push({ start: body.getStart(sf) + 1, end: body.getStart(sf) + 1, text: '\n  const { t } = useT()' });
    } else {
      // concise arrow body: (props) => <jsx/>  ->  (props) => { const { t } = useT(); return <jsx/> }
      hookInserts.push({ start: body.getStart(sf), end: body.end, text: `{ const { t } = useT(); return ${body.getText(sf)} }` });
    }
  }
  const all = [...edits.map(({ hookFrom, ...e }) => e), ...hookInserts].sort((a, b) => b.start - a.start || b.end - a.end);
  let out = text;
  for (const e of all) out = out.slice(0, e.start) + e.text + out.slice(e.end);
  const changed = out !== text;
  if (changed) {
    const hasUseT = /\buseT\b/.test(out) && needsHook.size > 0;
    const importNames = [needsHook.size ? 'useT' : null, needsTx ? 'tx' : null, edits.some((e) => /^t\(/.test(e.text)) && !needsHook.size ? 't' : null].filter(Boolean);
    if (importNames.length && !/from '@\/i18n'/.test(out)) {
      const m = [...out.matchAll(/^import .*$/gm)].pop();
      const at = m ? m.index + m[0].length : 0;
      out = out.slice(0, at) + `\nimport { ${[...new Set(importNames)].join(', ')} } from '@/i18n'` + out.slice(at);
    } else if (importNames.length) {
      out = out.replace(/import \{([^}]*)\} from '@\/i18n'/, (m0, names) => { const set = new Set(names.split(',').map((s) => s.trim()).filter(Boolean)); importNames.forEach((n) => set.add(n)); return `import { ${[...set].join(', ')} } from '@/i18n'`; });
    }
    void hasUseT;
    if (!dry) fs.writeFileSync(file, out);
  }
  return { changed, count: edits.length, skipped, todoRender };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2); const dry = args.includes('--dry'); const report = args.includes('--report');
  const targets = args.filter((a) => !a.startsWith('--'));
  let total = 0, changedFiles = 0; const skipped = []; const todo = [];
  for (const f of files(targets)) {
    if (isExcluded(f)) continue;
    const r = processFile(f, { dry });
    total += r.count; if (r.changed) changedFiles++; skipped.push(...r.skipped); todo.push(...r.todoRender);
  }
  console.log(`${dry ? '[dry] ' : ''}${total} strings converted in ${changedFiles} files; ${skipped.length} need manual work; ${todo.length} module-level constants to wire`);
  if (report) { fs.writeFileSync(path.join(ROOT, 'i18n/todo-web-manual.txt'), skipped.join('\n') + '\n'); fs.writeFileSync(path.join(ROOT, 'i18n/todo-web-constants.txt'), todo.join('\n') + '\n'); console.log('reports: i18n/todo-web-manual.txt, i18n/todo-web-constants.txt'); }
}
