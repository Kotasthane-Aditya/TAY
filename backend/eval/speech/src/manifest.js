// Dataset manifest (JSONL, one item per line) loading and validation. See ../README.md for the field reference.
import fs from 'node:fs';
import path from 'node:path';

export const CATEGORIES = ['marathi', 'hindi', 'english', 'marathi-english', 'hindi-english'];
export const TARGET_PER_CATEGORY = 40;
export const PROVENANCE = ['real-human', 'synthetic', 'author-written'];
const PRIORITIES = ['high', 'medium', 'low'];
const ENVIRONMENTS = ['quiet', 'noisy'];
const SPEEDS = ['normal', 'fast'];

export function loadManifest(dir) {
  const file = path.join(dir, 'manifest.jsonl');
  if (!fs.existsSync(file)) throw new Error(`No manifest.jsonl in ${dir}`);
  const items = fs
    .readFileSync(file, 'utf8')
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith('//'))
    .map((l, i) => {
      try {
        return JSON.parse(l);
      } catch (e) {
        throw new Error(`${file}:${i + 1}: invalid JSON (${e.message})`);
      }
    });
  return { dir, file, items };
}

/** Returns { errors:[], warnings:[], counts:{ byCategory, byProvenance, withAudio } }. Never throws on bad items. */
export function validateManifest({ dir, items }) {
  const errors = [];
  const warnings = [];
  const ids = new Set();
  const counts = { byCategory: Object.fromEntries(CATEGORIES.map((c) => [c, 0])), byProvenance: {}, realByCategory: Object.fromEntries(CATEGORIES.map((c) => [c, 0])), withAudio: 0, speakers: new Set() };
  for (const [i, it] of items.entries()) {
    const at = `item ${i + 1}${it?.id ? ` (${it.id})` : ''}`;
    const need = (cond, msg) => { if (!cond) errors.push(`${at}: ${msg}`); };
    need(typeof it.id === 'string' && /^[A-Za-z0-9_-]{3,40}$/.test(it.id), 'id must be 3-40 chars [A-Za-z0-9_-]');
    if (ids.has(it.id)) errors.push(`${at}: duplicate id`);
    ids.add(it.id);
    need(CATEGORIES.includes(it.category), `category must be one of ${CATEGORIES.join(', ')}`);
    need(PROVENANCE.includes(it.provenance), `provenance must be one of ${PROVENANCE.join(', ')}`);
    need(typeof it.referenceTranscript === 'string' && it.referenceTranscript.trim().length > 0, 'referenceTranscript (manually verified) is required');
    need(it.expected && typeof it.expected === 'object', 'expected{} is required');
    const ex = it.expected ?? {};
    need(['task', 'expense'].includes(ex.kind ?? 'task'), 'expected.kind must be task|expense');
    if (ex.date != null) need(/^\d{4}-\d{2}-\d{2}$/.test(ex.date), 'expected.date must be YYYY-MM-DD or null');
    if (ex.time != null) need(/^\d{2}:\d{2}$/.test(ex.time), 'expected.time must be HH:MM or null');
    if (ex.amount != null) need(typeof ex.amount === 'number', 'expected.amount must be a number or null');
    if (ex.priority != null) need(PRIORITIES.includes(ex.priority), 'expected.priority must be high|medium|low');
    need(!Number.isNaN(Date.parse(it.referenceTime ?? '')), 'referenceTime (ISO) is required: relative dates are resolved against it');
    if (it.provenance === 'real-human') {
      need(typeof it.speakerId === 'string' && /^S\d{2,4}$/.test(it.speakerId), 'real-human items need a non-identifying speakerId like S017');
      need(it.consent === true, 'real-human items need consent:true (the speaker agreed to the recording being used for evaluation)');
      need(it.conditions && ENVIRONMENTS.includes(it.conditions.environment) && SPEEDS.includes(it.conditions.speed), `conditions.environment (${ENVIRONMENTS}) and conditions.speed (${SPEEDS}) are required`);
      need(typeof it.audio === 'string', 'real-human items need an audio file');
      if (it.speakerId) counts.speakers.add(it.speakerId);
    }
    if (it.audio) {
      counts.withAudio++;
      const p = path.resolve(dir, it.audio);
      if (!fs.existsSync(p)) errors.push(`${at}: audio file not found: ${it.audio}`);
    }
    if (CATEGORIES.includes(it.category)) {
      counts.byCategory[it.category]++;
      if (it.provenance === 'real-human') counts.realByCategory[it.category]++;
    }
    counts.byProvenance[it.provenance] = (counts.byProvenance[it.provenance] ?? 0) + 1;
    if (/[०-९]/.test(it.referenceTranscript ?? '')) warnings.push(`${at}: write numbers as ASCII digits in referenceTranscript (the system's documented convention)`);
  }
  for (const c of CATEGORIES) {
    if (counts.realByCategory[c] < TARGET_PER_CATEGORY) warnings.push(`category ${c}: ${counts.realByCategory[c]}/${TARGET_PER_CATEGORY} real-human samples`);
  }
  return { errors, warnings, counts: { ...counts, speakers: counts.speakers.size } };
}
