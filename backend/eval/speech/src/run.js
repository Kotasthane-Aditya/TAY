#!/usr/bin/env node
// Evaluation CLI for multilingual voice input. See ../README.md.
//
//   node eval/speech/src/run.js validate   <datasetDir>
//   node eval/speech/src/run.js transcribe <datasetDir> [--language auto|en-IN|hi-IN|mr-IN] [--out file.jsonl]
//   node eval/speech/src/run.js extract    <datasetDir> [--provider gemini|heuristic] [--transcripts file.jsonl] [--out file.jsonl]
//   node eval/speech/src/run.js report     <datasetDir> [--transcripts file.jsonl] [--extractions file.jsonl] [--name label]
//   node eval/speech/src/run.js synth      <textDatasetDir> <outDir>        (PROVISIONAL synthetic clips for pipeline checks only)
//
// Safety: this CLI never reads backend/.env (DOTENV_CONFIG_PATH is pointed at /dev/null before config is loaded).
// The Gemini key must be in the environment (GEMINI_API_KEY); it is never printed. It only talks to Google's API, never to
// the deployed tay.co.in server or any database.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { CATEGORIES, loadManifest, TARGET_PER_CATEGORY, validateManifest } from './manifest.js';
import * as M from './metrics.js';

process.env.DOTENV_CONFIG_PATH = process.env.DOTENV_CONFIG_PATH || '/dev/null';
const here = path.dirname(fileURLToPath(import.meta.url));
const resultsDir = path.resolve(here, '../results');

const [cmd, dataset, ...rest] = process.argv.slice(2);
const flags = {};
const positional = [];
for (let i = 0; i < rest.length; i++) {
  if (rest[i].startsWith('--')) flags[rest[i].slice(2)] = rest[++i];
  else positional.push(rest[i]);
}
const die = (msg) => { console.error(msg); process.exit(2); };
const readJsonl = (f) => fs.readFileSync(f, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l));
const writeJsonl = (f, rows) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, rows.map((r) => JSON.stringify(r)).join('\n') + '\n'); };
const tag = (dir) => path.basename(path.resolve(dir));

async function loadBackend() {
  const { config } = await import('../../../src/config.js');
  return config;
}

async function main() {
  if (!cmd || !dataset) die('usage: run.js <validate|transcribe|extract|report|synth> <datasetDir> [flags]');
  const m = loadManifest(dataset);

  if (cmd === 'validate') {
    const v = validateManifest(m);
    console.log(`items: ${m.items.length} | with audio: ${v.counts.withAudio} | speakers: ${v.counts.speakers}`);
    console.log('by provenance:', JSON.stringify(v.counts.byProvenance));
    console.log('by category  :', JSON.stringify(v.counts.byCategory));
    console.log('real-human   :', JSON.stringify(v.counts.realByCategory), `(target ${TARGET_PER_CATEGORY} each)`);
    for (const w of v.warnings.slice(0, 30)) console.log('warning:', w);
    for (const e of v.errors) console.log('ERROR:', e);
    process.exit(v.errors.length ? 1 : 0);
  }

  if (cmd === 'transcribe') {
    const key = process.env.GEMINI_API_KEY;
    if (!key) die('GEMINI_API_KEY is not set in the environment.');
    const config = await loadBackend();
    const { SttService } = await import('../../../src/stt/service.js');
    const { GeminiTranscriber } = await import('../../../src/stt/gemini-transcribe.js');
    const { MemorySpeechStore } = await import('../../../src/stt/store.js');
    const { SPEECH_CONSENT_VERSION } = await import('../../../src/stt/consent.js');
    const cfg = { ...config({ ...process.env, STT_PROVIDER: 'gemini', GEMINI_API_KEY: key }).stt, ratePerMinute: 0, monthlyRequestsPerUser: 0, monthlySecondsPerUser: 0, monthlyRequestsGlobal: 0, monthlySecondsGlobal: 0, maxConcurrent: 8 };
    const store = new MemorySpeechStore();
    await store.setConsent('eval', { granted: true, version: SPEECH_CONSENT_VERSION });
    const stt = new SttService({ cfg, store, transcriber: new GeminiTranscriber({ apiKey: key, model: cfg.model, apiRevision: cfg.apiRevision, timeoutMs: cfg.timeoutMs }) });
    const auth = { userId: 'eval', user: { language: 'en-IN' } };
    const language = flags.language ?? 'auto';
    const rows = [];
    for (const it of m.items.filter((x) => x.audio)) {
      const audio = fs.readFileSync(path.resolve(m.dir, it.audio));
      const started = Date.now();
      try {
        const response = await stt.handle(auth, { audio, language, client: 'eval' });
        rows.push({ id: it.id, ok: true, language, latencyMs: Date.now() - started, response });
      } catch (e) {
        rows.push({ id: it.id, ok: false, language, latencyMs: Date.now() - started, status: e.status, code: e.code, message: e.message, fields: e.fields });
      }
      process.stdout.write(rows.at(-1).ok ? '.' : 'x');
    }
    const out = flags.out ?? path.join(resultsDir, `${tag(dataset)}.transcripts.jsonl`);
    writeJsonl(out, rows);
    console.log(`\n${rows.filter((r) => r.ok).length}/${rows.length} transcribed → ${out}`);
    return;
  }

  if (cmd === 'extract') {
    const provider = flags.provider ?? 'gemini';
    const config = await loadBackend();
    const cfg = config({ ...process.env, NODE_ENV: 'development' }).ai;
    let ai;
    if (provider === 'gemini') {
      if (!process.env.GEMINI_API_KEY) die('GEMINI_API_KEY is not set in the environment.');
      const { GeminiAiProvider } = await import('../../../src/ai/gemini.js');
      ai = new GeminiAiProvider({ apiKey: process.env.GEMINI_API_KEY, model: cfg.geminiModel, timeoutMs: cfg.geminiTimeoutMs, thinkingLevel: cfg.geminiThinkingLevel });
    } else {
      const { HeuristicAiProvider } = await import('../../../src/ai/heuristic.js');
      ai = new HeuristicAiProvider();
    }
    const transcripts = flags.transcripts && fs.existsSync(flags.transcripts) ? new Map(readJsonl(flags.transcripts).map((r) => [r.id, r])) : new Map();
    const rows = [];
    const run = async (it, source, text, language) => {
      const started = Date.now();
      try {
        const response = await ai.extract({ text, language, timezone: it.timezone ?? 'Asia/Kolkata', referenceTime: it.referenceTime, multi: true, categories: [], currency: 'INR' });
        rows.push({ id: it.id, source, ok: true, provider: response.provider ?? provider, fallbackReason: response.fallbackReason, latencyMs: Date.now() - started, response });
      } catch (e) {
        rows.push({ id: it.id, source, ok: false, message: e.message });
      }
      process.stdout.write(rows.at(-1).ok ? '.' : 'x');
    };
    for (const it of m.items) {
      await run(it, 'reference', it.referenceTranscript, it.language ?? 'en-IN');
      const t = transcripts.get(it.id);
      if (t?.ok) await run(it, 'hypothesis', t.response.transcript, t.response.detectedLanguage ?? (t.response.requestedLanguage !== 'auto' ? t.response.requestedLanguage : 'en-IN'));
    }
    const out = flags.out ?? path.join(resultsDir, `${tag(dataset)}.extractions.${provider}.jsonl`);
    writeJsonl(out, rows);
    console.log(`\n${rows.length} extractions → ${out}`);
    return;
  }

  if (cmd === 'report') {
    const v = validateManifest(m);
    const transcripts = flags.transcripts && fs.existsSync(flags.transcripts) ? readJsonl(flags.transcripts) : [];
    const extractions = flags.extractions && fs.existsSync(flags.extractions) ? readJsonl(flags.extractions) : [];
    const name = flags.name ?? tag(dataset);
    const report = buildReport(m, v, transcripts, extractions);
    fs.mkdirSync(resultsDir, { recursive: true });
    fs.writeFileSync(path.join(resultsDir, `${name}.report.json`), JSON.stringify(report.data, null, 2));
    fs.writeFileSync(path.join(resultsDir, `${name}.report.md`), report.markdown);
    fs.writeFileSync(path.join(resultsDir, `${name}.title-review.csv`), report.titleCsv);
    console.log(report.markdown);
    return;
  }

  if (cmd === 'synth') {
    const outDir = positional[0];
    if (!outDir) die('synth needs an output directory');
    if (!process.env.GEMINI_API_KEY) die('GEMINI_API_KEY is not set in the environment.');
    await synth(m, outDir);
    return;
  }
  die(`unknown command ${cmd}`);
}

// ------------------------------------------------------------------------------------------------------------------ synth
async function synth(m, outDir) {
  const { wav16 } = await import('./wav.js');
  fs.mkdirSync(path.join(outDir, 'audio'), { recursive: true });
  const rows = [];
  for (const [i, it] of m.items.entries()) {
    const voice = ['Kore', 'Puck', 'Charon', 'Aoede'][i % 4];
    const res = await fetch('https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash-preview-tts:generateContent', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-goog-api-key': process.env.GEMINI_API_KEY },
      body: JSON.stringify({ contents: [{ parts: [{ text: it.referenceTranscript }] }], generationConfig: { responseModalities: ['AUDIO'], speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: voice } } } } }),
    });
    if (!res.ok) { process.stdout.write('x'); continue; }
    const part = (await res.json()).candidates?.[0]?.content?.parts?.find((p) => p.inlineData);
    if (!part) { process.stdout.write('x'); continue; }
    const file = `audio/${it.id}.wav`;
    fs.writeFileSync(path.join(outDir, file), wav16(Buffer.from(part.inlineData.data, 'base64'), 24000));
    rows.push({ ...it, audio: file, provenance: 'synthetic', synthVoice: voice });
    process.stdout.write('.');
  }
  writeJsonl(path.join(outDir, 'manifest.jsonl'), rows);
  console.log(`\n${rows.length} PROVISIONAL synthetic clips → ${outDir} (computer-generated speech: pipeline checks only, never a real-world accuracy claim)`);
}

// ------------------------------------------------------------------------------------------------------------------ report
const pct = (x, d = 1) => (x == null ? 'n/a' : `${(x * 100).toFixed(d)}%`);
const num = (x, d = 3) => (x == null ? 'n/a' : x.toFixed(d));
const median = (a) => { const v = a.filter((x) => x != null).sort((x, y) => x - y); return v.length ? v[Math.floor(v.length / 2)] : null; };

export function buildReport(m, v, transcripts, extractions) {
  const byId = new Map(m.items.map((i) => [i.id, i]));
  const tById = new Map(transcripts.map((t) => [t.id, t]));
  const data = { dataset: path.basename(path.resolve(m.dir)), generatedAt: new Date().toISOString(), counts: v.counts, transcription: {}, extraction: {}, failures: [] };

  // ---- transcription (per category + all)
  const groups = { all: m.items.filter((i) => i.audio) };
  for (const c of CATEGORIES) groups[c] = groups.all.filter((i) => i.category === c);
  for (const [g, items] of Object.entries(groups)) {
    const rows = items.map((it) => ({ it, t: tById.get(it.id) })).filter((x) => x.t);
    const ok = rows.filter((x) => x.t.ok);
    const per = ok.map(({ it, t }) => ({
      wer: M.wer(it.referenceTranscript, t.response.transcript),
      cer: M.cer(it.referenceTranscript, t.response.transcript),
      lang: M.languageIdOutcome(it.category, t.response),
      script: it.category.includes('-') ? M.scriptPreservation(it.referenceTranscript, t.response.transcript) : null,
      numbers: M.numberRecognition(it.referenceTranscript, t.response.transcript),
      names: M.nameRecognition(it.names, t.response.transcript),
      dates: M.datePhrasePreservation(it.referenceTranscript, t.response.transcript),
      incomplete: !!t.response.possiblyIncomplete,
      suggested: !!t.response.suggestedLanguage,
    }));
    const lang = { correct: 0, wrong: 0, uncertain: 0 };
    for (const p of per) if (p.lang) lang[p.lang]++;
    data.transcription[g] = {
      itemsWithAudio: items.length, attempted: rows.length, succeeded: ok.length, failed: rows.length - ok.length, notAttempted: items.length - rows.length,
      werMean: M.mean(per.map((p) => p.wer)), werMedian: median(per.map((p) => p.wer)), cerMean: M.mean(per.map((p) => p.cer)),
      languageId: lang,
      scriptLatinKept: M.mean(per.map((p) => p.script?.latinKept)), scriptDevanagariKept: M.mean(per.map((p) => p.script?.devanagariKept)),
      numberRecognition: M.mean(per.map((p) => p.numbers)), nameRecognition: M.mean(per.map((p) => p.names)), datePhrasePreservation: M.mean(per.map((p) => p.dates)),
      possiblyIncomplete: per.filter((p) => p.incomplete).length, languageSuggested: per.filter((p) => p.suggested).length,
    };
    for (const r of rows.filter((x) => !x.t.ok)) data.failures.push({ stage: 'transcription', id: r.it.id, category: r.it.category, error: `${r.t.status ?? ''} ${r.t.code ?? ''} ${r.t.message ?? ''}`.trim() });
  }

  // ---- extraction (reference transcript = extraction alone; hypothesis transcript = end to end)
  const titleRows = [['id', 'category', 'source', 'transcript', 'expectedKeywords', 'producedTitle', 'autoVerdict', 'manualVerdict']];
  for (const source of ['reference', 'hypothesis']) {
    const rows = extractions.filter((r) => r.source === source);
    if (!rows.length) continue;
    const agg = (items, collect = false) => {
      const fields = { title: [0, 0], date: [0, 0], time: [0, 0], amount: [0, 0], priority: [0, 0] }; // [correct, applicable]
      let complete = 0;
      let applicableItems = 0;
      let fallback = 0;
      let errors = 0;
      let ambiguousItems = 0;
      let ambiguousOk = 0;
      let ambiguousFlagged = 0;
      for (const r of items) {
        const it = byId.get(r.id);
        if (!r.ok) { errors++; applicableItems++; for (const f of Object.keys(fields)) { const applies = f === 'title' ? it.expected.titleKeywords?.length : f === 'amount' ? it.expected.amount != null : it.expected[f] != null || (f === 'date' && it.expected.noDeadline); if (applies) fields[f][1]++; } if (collect) data.failures.push({ stage: `extraction/${source}`, id: it.id, category: it.category, error: r.message }); continue; }
        if (r.provider === 'heuristic' && r.fallbackReason) fallback++;
        const s = M.scoreExtraction(it.expected, r.response, { tz: it.timezone ?? 'Asia/Kolkata' });
        applicableItems++;
        for (const [f, val] of Object.entries(s.fields)) if (val !== null) { fields[f][1]++; if (val) fields[f][0]++; }
        if (s.complete) complete++;
        if (it.expected.ambiguous) { ambiguousItems++; if (s.fields.date) ambiguousOk++; if (s.notes.some((n) => n.includes('(ideal)'))) ambiguousFlagged++; }
        if (!s.complete && collect) data.failures.push({ stage: `extraction/${source}`, id: it.id, category: it.category, expected: it.expected, got: summarise(r.response), fields: s.fields });
        titleRows.push([it.id, it.category, source, `${source === 'reference' ? it.referenceTranscript : tById.get(it.id)?.response?.transcript ?? ''}`, (it.expected.titleKeywords ?? []).join('|'), r.response.candidates?.[0]?.actionItem?.value ?? r.response.expenses?.[0]?.description?.value ?? '', s.fields.title === null ? 'n/a' : s.fields.title ? 'ok' : 'check', '']);
      }
      return { items: items.length, completeTasks: complete, completeTaskAccuracy: items.length ? complete / items.length : null, fields: Object.fromEntries(Object.entries(fields).map(([k, [c, n]]) => [k, { correct: c, applicable: n, accuracy: n ? c / n : null, notApplicable: items.length - n }])), providerFallbacks: fallback, errors, ambiguousItems, ambiguousOk, ambiguousFlagged };
    };
    data.extraction[source] = { all: agg(rows, true) };
    for (const c of CATEGORIES) { const sub = rows.filter((r) => byId.get(r.id)?.category === c); if (sub.length) data.extraction[source][c] = agg(sub); }
  }

  const md = renderMarkdown(data, v);
  return { data, markdown: md, titleCsv: titleRows.map((r) => r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(',')).join('\n') + '\n' };
}

function summarise(r) {
  const c = r?.candidates?.[0];
  const e = r?.expenses?.[0];
  return { title: c?.actionItem?.value, due: c?.deadline?.value, ambiguous: c?.deadline?.ambiguous, priority: c?.priority?.value, expense: e ? { amount: e.amount?.value, spentOn: e.spentOn?.value } : undefined, provider: r?.provider };
}

function renderMarkdown(d, v) {
  const real = v.counts.realByCategory;
  const realTotal = Object.values(real).reduce((a, b) => a + b, 0);
  const enough = CATEGORIES.every((c) => real[c] >= TARGET_PER_CATEGORY);
  const L = [];
  L.push(`# Multilingual voice evaluation: ${d.dataset}`, '', `Generated ${d.generatedAt}`, '');
  L.push(enough
    ? `> Dataset meets the target: **${realTotal} real-human samples** (≥ ${TARGET_PER_CATEGORY} per category).`
    : `> ⚠ **REAL-WORLD ACCURACY IS NOT ESTABLISHED BY THIS REPORT.** Real human recordings: **${realTotal} of ${TARGET_PER_CATEGORY * CATEGORIES.length}** required (${CATEGORIES.map((c) => `${c} ${real[c]}/${TARGET_PER_CATEGORY}`).join(', ')}). Provenance of the items scored here: ${JSON.stringify(v.counts.byProvenance)}. Synthetic (computer-generated) and author-written items only check the pipeline; they say nothing about real speakers, accents, noise or microphones.`, '');
  const t = d.transcription;
  if (t.all?.attempted) {
    L.push('## 1. Transcription (speech → text)', '', '| Category | audio | ok | failed | WER mean | WER median | CER mean | lang ✓ / ✗ / ? | Latin kept | Devanagari kept | numbers | names | date words | incomplete | lang suggested |', '|---|---:|---:|---:|---:|---:|---:|---|---:|---:|---:|---:|---:|---:|---:|');
    for (const [g, x] of Object.entries(t)) {
      if (!x.attempted) continue;
      L.push(`| ${g} | ${x.itemsWithAudio} | ${x.succeeded} | ${x.failed} | ${pct(x.werMean)} | ${pct(x.werMedian)} | ${pct(x.cerMean)} | ${x.languageId.correct} / ${x.languageId.wrong} / ${x.languageId.uncertain} | ${pct(x.scriptLatinKept)} | ${pct(x.scriptDevanagariKept)} | ${pct(x.numberRecognition)} | ${pct(x.nameRecognition)} | ${pct(x.datePhrasePreservation)} | ${x.possiblyIncomplete} | ${x.languageSuggested} |`);
    }
    L.push('', 'Failed transcriptions count as failures (they are listed below, never dropped). Language ID “?” = the service declined to decide; it is not counted as correct. WER/CER use the normalisation documented in `src/metrics.js`.', '');
  } else L.push('## 1. Transcription', '', '_No transcription results supplied (no audio, or `transcribe` not run)._', '');
  for (const source of ['reference', 'hypothesis']) {
    const e = d.extraction[source];
    if (!e) continue;
    L.push(`## 2${source === 'reference' ? 'a' : 'b'}. Task extraction from the ${source === 'reference' ? 'REFERENCE transcript (extraction stage alone)' : 'TRANSCRIBED text (end to end)'}`, '', '| Category | items | complete tasks | title* | date | time | amount | priority | provider fallbacks | errors |', '|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|');
    for (const [g, x] of Object.entries(e)) {
      const f = (k) => `${pct(x.fields[k].accuracy)} (${x.fields[k].correct}/${x.fields[k].applicable})`;
      L.push(`| ${g} | ${x.items} | **${pct(x.completeTaskAccuracy)}** (${x.completeTasks}/${x.items}) | ${f('title')} | ${f('date')} | ${f('time')} | ${f('amount')} | ${f('priority')} | ${x.providerFallbacks} | ${x.errors} |`);
    }
    const a = e.all;
    L.push('', `Not applicable per field (no expectation for that field): ${Object.entries(a.fields).map(([k, x]) => `${k} ${x.notApplicable}`).join(', ')}. Ambiguous-date items: ${a.ambiguousOk}/${a.ambiguousItems} safe (${a.ambiguousFlagged} flagged as ambiguous with the expected date offered = ideal; the rest left the deadline empty rather than guessing). Items where Gemini failed and the heuristic answered are counted above, not hidden.`, '');
  }
  L.push('\\* title is an automatic **proxy** (all expected keywords present, in the original script). Review `*.title-review.csv` by hand for true semantic correctness.', '');
  L.push('## 3. Failed cases', '', d.failures.length ? d.failures.slice(0, 60).map((f) => `- **${f.id}** (${f.category}, ${f.stage}): ${f.error ?? ''}${f.expected ? ` expected ${JSON.stringify(f.expected)} → got ${JSON.stringify(f.got)}` : ''}`).join('\n') : '_None._', '');
  L.push('## 4. Limitations', '', '- Targets (90% complete-task accuracy, per-language) are engineering goals, not guarantees.', '- Results only describe the items in this dataset and the model/prompt versions of the day.', '- Numbers are compared as digits; spelled-out number words in a reference transcript are a known mismatch source.', '');
  return L.join('\n');
}

// Run the CLI only when executed directly (the report builder is also imported by the tests).
if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  main().catch((e) => { console.error(e?.stack ?? e); process.exit(1); });
}
