// Heuristic appointment parser: extracts title, withPerson, contactInfo, venue, scheduledAt, durationMinutes, notes.
import * as chrono from 'chrono-node';
import { fromWall, isValidTimezone, toWall, tzOffsetMinutes, wallAt, wallOf } from '../lib/timezone.js';

function cleanStr(s) {
  return String(s ?? '').trim().replace(/\s+/g, ' ');
}

function cap(s) {
  const t = cleanStr(s);
  return t ? t[0].toUpperCase() + t.slice(1) : '';
}

export function appointmentFrom(rawText, { ref = new Date(), tz = 'UTC' } = {}) {
  const text = cleanStr(rawText);
  const zone = isValidTimezone(tz) ? tz : 'UTC';

  // 1. Contact info (email or phone)
  const emailMatch = text.match(/\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/i);
  const phoneMatch = text.match(/(?:\+?\d[\d\s()-]{7,}\d)/);
  const contactInfo = emailMatch?.[0] ?? (phoneMatch ? cleanStr(phoneMatch[0]) : undefined);

  // 2. Duration ("for 45 minutes", "for 1.5 hours", "30 mins")
  let durationMinutes = 30;
  let working = text;
  const durMin = working.match(/\bfor\s+(\d{1,3})\s*(?:min(?:ute)?s?|m)\b/i);
  const durHr = working.match(/\bfor\s+(\d+(?:\.\d+)?)\s*(?:hour?s?|hr?s?)\b/i);
  if (durMin) {
    durationMinutes = Math.min(Math.max(Number(durMin[1]), 5), 480);
    working = working.replace(durMin[0], ' ');
  } else if (durHr) {
    durationMinutes = Math.min(Math.max(Math.round(Number(durHr[1]) * 60), 5), 480);
    working = working.replace(durHr[0], ' ');
  }

  // 3. Date & time via chrono-node
  const results = chrono.parse(working, { instant: ref, timezone: tzOffsetMinutes(zone, ref) }, { forwardDate: true });
  let scheduledAt;
  if (results[0]) {
    const r = results[0];
    const d = r.start.date();
    const wall = toWall(d, zone);
    const hasTime = r.start.isCertain('hour');
    const resolvedWall = hasTime ? wall : wallAt(wallOf(wall.y, wall.m, wall.d), 10, 0);
    scheduledAt = fromWall(resolvedWall, zone).toISOString();
    working = working.replace(r.text, ' ');
  } else {
    const fallback = new Date(ref);
    fallback.setMinutes(0, 0, 0);
    fallback.setHours(fallback.getHours() + 2);
    scheduledAt = fallback.toISOString();
  }

  if (contactInfo) working = working.replace(contactInfo, ' ');

  // 4. Venue ("at SmileCare Clinic", "in MG Road Office", "venue: ...")
  let venue;
  const venueMatch = working.match(/\b(?:at|in|venue|location)\s+([^,.;]+?)(?=\s+(?:with|for|on|about|regarding|phone|call|email)\b|[,.;]|$)/i);
  if (venueMatch) {
    const v = cleanStr(venueMatch[1]);
    if (v && !/^\d{1,2}(?::\d{2})?\s*(?:am|pm)?$/i.test(v)) {
      venue = v.slice(0, 200);
      working = working.replace(venueMatch[0], ' ');
    }
  }

  // 5. Person ("with Praja", "with Dr. Meera Kulkarni", "meet Rohan")
  let withPerson = '';
  const withMatch = working.match(/\bwith\s+([A-Za-z][A-Za-z.\s&'-]{1,60}?)(?=\s+(?:at|in|on|for|about|regarding|to|phone|email)\b|[,.;]|$)/i);
  if (withMatch) {
    withPerson = cleanStr(withMatch[1]);
    working = working.replace(withMatch[0], ' ');
  } else {
    const meetMatch = working.match(/\b(?:meet|see|visit)\s+([A-Z][A-Za-z.\s&'-]{1,50}?)(?=\s+(?:at|in|on|for|about|regarding)\b|[,.;]|$)/);
    if (meetMatch) {
      withPerson = cleanStr(meetMatch[1]);
      working = working.replace(meetMatch[0], ' ');
    }
  }

  // 6. Purpose / Title
  let title = cleanStr(
    working
      .replace(/^(?:i\s+want\s+(?:an\s+)?|book\s+(?:an\s+)?|schedule\s+(?:an\s+)?|set\s+(?:up\s+)?(?:an\s+)?|create\s+(?:an\s+)?|add\s+(?:an\s+)?|make\s+(?:an\s+)?|need\s+(?:an\s+)?)/i, '')
      .replace(/\b(?:an?\s+)?appointment\b/gi, '')
      .replace(/\b(?:for|about|regarding|on|at|to)\s*$/i, '')
      .replace(/^[\s,.;:-]+|[\s,.;:-]+$/g, ''),
  );

  if (!title) {
    title = withPerson ? `Appointment with ${withPerson}` : 'Appointment';
  } else {
    title = cap(title).slice(0, 200);
  }

  return {
    title,
    withPerson: withPerson || '',
    contactInfo,
    venue,
    scheduledAt,
    durationMinutes,
    notes: text !== title ? text : undefined,
  };
}
