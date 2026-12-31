// "Who is under me": one definition shared by the assignment permission check and the AI audience suggestion.
// A person reports to me when an admin set me as their manager, or when their own "Reports to" names me.
// "Reports to" is a comma-separated list of `Post`, `Name`, `Post — Name` or `Post — Name · mobile`.

const lower = (s) => (typeof s === 'string' ? s.trim().toLowerCase() : '');
const digits = (s) => (typeof s === 'string' ? s.replace(/\D/g, '') : '');

/** @param person { managerId?, reportsTo? }  @param me { id, name?, phone?, jobRole?, designationName? } */
export function reportsDirectlyTo(person, me) {
  if (person.managerId && person.managerId === me.id) return true;
  const myName = lower(me.name);
  const myPhone = digits(me.phone).slice(-10);
  const targets = [lower(me.jobRole), lower(me.designationName), myName].filter(Boolean);
  return String(person.reportsTo ?? '')
    .split(',')
    .map(lower)
    .filter(Boolean)
    .some((t) => {
      if (targets.includes(t)) return true;
      if (myPhone.length >= 7 && digits(t).length >= 7 && digits(t).slice(-10) === myPhone) return true;
      const sep = t.indexOf(' — ');
      return sep !== -1 && !!myName && t.slice(sep + 3).split('·')[0].trim() === myName;
    });
}

/** Everyone below `me`: direct reports, their reports, and so on. Cycles are harmless. */
export function allReportsOf(me, people) {
  const found = new Set([me.id]);
  const queue = [me];
  while (queue.length) {
    const lead = queue.shift();
    for (const p of people) {
      if (found.has(p.id) || !reportsDirectlyTo(p, lead)) continue;
      found.add(p.id);
      queue.push(p);
    }
  }
  found.delete(me.id);
  return people.filter((p) => found.has(p.id));
}
