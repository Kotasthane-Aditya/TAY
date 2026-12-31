// Who is a task for? Rules used when Gemini is not configured or fails (offline demo, quota, timeout).
// Input people carry a short `ref`; the result names people by ref only:
//   { key, audience: 'me' | 'others' | 'me_and_others', refs: string[], group?: string, confidence }
// Over-assigning notifies the wrong people, so anything unclear stays with the person who wrote the task.

export const AUDIENCES = ['me', 'others', 'me_and_others'];

/** One regex serves both the task text and a person's post / role / department / teams, unless `who` narrows the latter. */
const SPECIALTIES = [
  { label: 'Backend', craft: true, re: /\bback[\s-]?end\b|\bserver[\s-]?side\b|\bapis?\b|\bmicro-?services?\b|\bdatabase\b|\bnode(?:\.?js)?\b|\bspring ?boot\b|\bdjango\b|\blaravel\b|बैक ?ए[ंन]ड|बॅक ?ए[ंन]ड|बैकेंड|बॅकेंड/iu, who: /\bback[\s-]?end\b|\bserver[\s-]?side\b|\bapi\b|\bnode(?:\.?js)?\b|\bjava\b|\bspring ?boot\b|\bdjango\b|\blaravel\b|\bfull[\s-]?stack\b/iu },
  { label: 'Frontend', craft: true, re: /\bfront[\s-]?end\b|\breact(?:\.?js)?\b|\bangular\b|\bvue(?:\.?js)?\b|\bweb ?pages?\b|फ्र[ंॉ]?[नं]?ट ?ए[ंन]ड|फ्रंटेंड/iu, who: /\bfront[\s-]?end\b|\breact(?:\.?js)?\b(?! native)|\bangular\b|\bvue(?:\.?js)?\b|\bui (?:developer|engineer)\b|\bfull[\s-]?stack\b/iu },
  { label: 'Design', craft: true, re: /\bui\b|\bux\b|\bfigma\b|\bwireframes?\b|\bmock-?ups?\b|\bdesigners?\b|\bdesign (?:team|people|department)\b|डिज़ाइनर|डिजाइनर|डिझायनर/iu, who: /\bux\b|\bui\b(?! (?:developer|engineer))|\bdesign(?:er|s)?\b/iu },
  { label: 'Mobile', craft: true, re: /\bandroid\b|\bios\b|\bflutter\b|\bmobile (?:app|team|developers?)\b|\breact native\b/iu },
  { label: 'Testing', craft: true, re: /\bqa\b|\btesters?\b|\btest(?:ing)? team\b|\bquality (?:assurance|analysts?|team)\b|\bregression\b|टेस्टिंग|टेस्टर/iu, who: /\bqa\b|\btest(?:er|ers|ing)?\b|\bquality\b|\bsdet\b/iu },
  { label: 'DevOps', craft: true, re: /\bdev[\s-]?ops\b|\bsre\b|\bkubernetes\b|\bci\/?cd\b|\binfra(?:structure)?\b/iu, who: /\bdev[\s-]?ops\b|\bsre\b|\binfra(?:structure)?\b|\bcloud\b|\bsystem admin/iu },
  { label: 'Data', craft: true, re: /\bdata (?:team|science|scientists?|analysts?|engineers?)\b|\bmachine learning\b/iu },
  { label: 'HR', re: /\bhr\b|\bhuman resources?\b|\brecruit(?:er|ers|ment|ing)?\b|\bpayroll\b|एच ?आर\b|एचआर/iu, who: /\bhr\b|\bhuman resources?\b|\brecruit|\btalent\b|\bpeople ops\b/iu },
  { label: 'Finance', re: /\bfinance\b|\baccountants?\b|\baccounts (?:team|department|people)\b|\bgst\b|\baudit\b|फ[ाि]?इन[ाे]?न्स|अकाउंट्स/iu, who: /\bfinance\b|\baccount(?:s|ant|ants|ing)\b|\baudit/iu },
  { label: 'Sales', re: /\bsales\b|\bbusiness development\b|\bbde?\b|सेल्स/iu },
  { label: 'Marketing', re: /\bmarketing\b|\bseo\b|\bsocial media\b|\bcontent (?:team|writers?)\b|मार्केटिंग/iu, who: /\bmarketing\b|\bseo\b|\bsocial media\b|\bcontent\b/iu },
  { label: 'Support', re: /\b(?:customer |tech(?:nical)? )?support (?:team|people|staff|agents?|executives?)\b|\bcustomer (?:care|support|success)\b|\bhelp ?desk\b/iu, who: /\bsupport\b|\bcustomer (?:care|success)\b|\bhelp ?desk\b/iu },
  { label: 'Operations', re: /\boperations?\b|\bops team\b|\blogistics\b|ऑपरेशन्?स/iu, who: /\boperations?\b|\bops\b|\blogistics\b/iu },
];
const GROUP_NOUN = '(?:teams?|developers?|devs?|engineers?|people|folks|guys|members|staff|department|dept|testers?|designers?|executives?|managers?|टीम|डेवलपर्?स?|डेव्हलपर्?स?|लोग|लोक)';

const EVERYONE = /\b(?:everyone|everybody|all (?:the )?(?:employees|staff|members|team members)|(?:the )?(?:whole|entire) (?:team|company|office|organi[sz]ation)|my (?:whole |entire )?team|all of (?:us|you)|sabhi|sagle)\b|सभी को|सब लोग|सगळ्यांना|सगळे|सर्वांना/iu;
/** The writer takes part too. */
const TOGETHER = /\b(?:we|we'll|we’ll|us|let'?s|let’s|together|with me|and me|me and|meet me|join me|call me|myself and|i and|and i|hum|apan|aapan|milkar|milke)\b|हम|आपण|मिलकर|मिळून|माझ्यासोबत|मेरे साथ/iu;
const MEET = /\b(?:connect|discuss|discussion|meet|meeting|sync|catch[\s-]?up|stand-?up|brainstorm|huddle|call with|review with|sit with|align with)\b|मीटिंग|बैठक|चर्चा|भेट/iu;
/** Work handed over: the writer is not a participant ("ask the backend team to discuss it with the client"). */
const DELEGATE = /\b(?:ask|tell|assign|inform|instruct|get|have|let) (?:the |all |our |my )?[\p{L}\s/-]{0,40}?\b(?:to|that|about|know)\b|\b(?:team|developers?|devs?|engineers?|designers?|testers?|people|staff) (?:should|must|need to|needs to|has to|have to|will)\b|को बोलो|ला सांग|से बोलो|ko bolo|la sanga?\b/iu;

const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** Whole-word search that also works for Devanagari (where \b does not). */
const hasPhrase = (text, phrase) => new RegExp(`(?<![\\p{L}\\p{N}])${escapeRe(phrase)}(?:s|es)?(?![\\p{L}\\p{N}])`, 'iu').test(text);
const profileOf = (p) => [p.post, p.jobRole, p.department, ...(p.teams ?? [])].filter(Boolean).join(' | ');

function namedPeople(text, people) {
  const full = people.filter((p) => p.name && p.name.trim().includes(' ') && hasPhrase(text, p.name.trim()));
  const byFirst = new Map();
  for (const p of people) {
    const first = p.name?.trim().split(/\s+/)[0] ?? '';
    if (first.length >= 3) byFirst.set(first.toLowerCase(), [...(byFirst.get(first.toLowerCase()) ?? []), p]);
  }
  const out = new Set(full);
  // A first name shared by several people is not guessed.
  for (const [first, list] of byFirst) if (list.length === 1 && hasPhrase(text, first)) out.add(list[0]);
  return [...out];
}

/** Specialties addressed as a group ("backend team") win over ones that are only the topic ("the backend API is ready"). */
function specialtiesIn(text) {
  const mentioned = SPECIALTIES.filter((s) => s.re.test(text));
  const addressed = mentioned.filter((s) => new RegExp(`(?:${s.re.source})[\\s/-]*${GROUP_NOUN}(?![a-z])|(?:${s.re.source})(?:\\s*(?:,|and|&|or|/)\\s*[\\p{L}/-]+){1,3}\\s+${GROUP_NOUN}(?![a-z])`, 'iu').test(text) || (s.label === 'Design' && /\bdesigners?\b/i.test(text)) || (s.label === 'Testing' && /\btesters?\b/i.test(text)));
  return addressed.length ? { list: addressed, addressed: true } : { list: mentioned, addressed: false };
}

/** "Backend Developer" is just the craft (a Node.js engineer fits too); "Senior Backend Developer" is one particular post. */
const isPlainCraft = (label, s) => s.re.test(label) && !label.replace(s.re, '').replace(new RegExp(GROUP_NOUN, 'giu'), '').trim();

/** Exact organisation words: a post, department or team whose own name is in the text. */
function namedGroups(text, people) {
  const hits = new Map();
  for (const p of people) {
    for (const g of [p.post, p.jobRole, p.department, ...(p.teams ?? [])]) {
      if (g && g.trim().length >= 3 && hasPhrase(text, g.trim())) hits.set(g.trim(), [...(hits.get(g.trim()) ?? []), p]);
    }
  }
  return hits;
}

/** @param task { key, title, description?, sourceText? } */
export function suggestAudience(task, people, mode) {
  const text = [task.sourceText, task.title, task.description].filter(Boolean).join('. ').normalize('NFC');
  const picked = new Set();
  let group;
  let confidence = 0.8;

  const names = namedPeople(text, people);
  const { list: specialties, addressed } = specialtiesIn(text);
  // "Ask Ravi from the backend team": Ravi only. "Ravi and the backend team": both.
  const namesOnly = names.length > 0 && !(addressed && /(?:\band\b|&|\+|,|\bwith\b)\s+(?:the |all |our |my )*[\p{L}/-]+(?:\s[\p{L}/-]+)?\s+(?:team|developers?|devs?|engineers?|people|staff|designers?|testers?)\b/iu.test(text));
  names.forEach((p) => picked.add(p));
  if (names.length) group = names.map((p) => p.name).join(', ');

  if (!namesOnly) {
    if (EVERYONE.test(text) && !specialties.length) {
      people.forEach((p) => picked.add(p));
      group = 'Everyone';
    } else {
      const groups = namedGroups(text, people);
      // "Operations Executive" must not also pull in the whole Operations department.
      const labels = [...groups.keys()].filter((a) => ![...groups.keys()].some((b) => b !== a && b.length > a.length && hasPhrase(b, a)));
      const labelText = labels.join(' | ');
      const found = [];
      for (const s of specialties) {
        if (labels.length && s.re.test(labelText) && !(s.craft && labels.some((l) => isPlainCraft(l, s)))) continue;
        const holders = people.filter((p) => (s.who ?? s.re).test(profileOf(p)));
        holders.forEach((p) => picked.add(p));
        found.push(s.label);
      }
      for (const l of labels) groups.get(l).forEach((p) => picked.add(p));
      if (!found.length && !labels.length && /\b(?:all|the|our|every|my) (?:the )?(?:developers?|devs|engineers|programmers)\b/i.test(text)) {
        people.filter((p) => /\b(?:developer|engineer|programmer|dev)\b/i.test(profileOf(p))).forEach((p) => picked.add(p));
        found.push('Developers');
      }
      const all = [...labels, ...found];
      if (all.length) group = [group, ...all].filter(Boolean).join(', ');
      if (!addressed && !labels.length && specialties.length) confidence = 0.55;
    }
  }

  const together = TOGETHER.test(text) || (MEET.test(text) && !DELEGATE.test(text));
  // A topic alone ("fix the API docs") is the writer's own work; it needs someone to be addressed, or company ("we", "meeting").
  const wantsOthers = !!mode || names.length > 0 || addressed || (!!group && (together || DELEGATE.test(text) || !specialties.length));
  if (!wantsOthers) return { key: task.key, audience: 'me', refs: [], confidence: group ? 0.5 : 0.7 };
  return {
    key: task.key,
    audience: mode ?? (together ? 'me_and_others' : 'others'),
    refs: people.filter((p) => picked.has(p)).map((p) => p.ref),
    ...(group ? { group: group.slice(0, 120) } : {}),
    confidence,
  };
}

/**
 * Turns a provider's raw suggestion into what the client may apply: only people from the caller's own pool,
 * the caller included or left out as the audience says, and `needsPeople` when others were wanted but nobody fits.
 */
export function finalizeSuggestion(raw, { key, meId, idByRef, mode }) {
  const audience = mode ?? (AUDIENCES.includes(raw?.audience) ? raw.audience : 'me');
  const others = audience === 'me' ? [] : [...new Set((raw?.refs ?? []).map((r) => idByRef.get(r)).filter(Boolean))];
  const needsPeople = audience !== 'me' && !others.length;
  const out = { key, mode: audience, assigneeIds: audience === 'others' ? others : [meId, ...others], needsPeople, confidence: raw?.confidence ?? 0.5 };
  if (audience !== 'me' && raw?.group) out.group = raw.group;
  return out;
}
