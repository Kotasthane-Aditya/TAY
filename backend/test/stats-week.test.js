import assert from 'node:assert/strict';
import test from 'node:test';
import { wallDdMmm, wallOf, wallStartOfWeek, wallYmd } from '../src/lib/timezone.js';

test('report weeks start on Monday (ISO), whatever day of the week the date is', () => {
  // 2026-11-23 is a Monday.
  for (const [day, expected] of [[23, '2026-11-23'], [24, '2026-11-23'], [25, '2026-11-23'], [28, '2026-11-23'], [29, '2026-11-23'], [30, '2026-11-30'], [22, '2026-11-16']]) {
    assert.equal(wallYmd(wallStartOfWeek(wallOf(2026, 11, day))), expected, `2026-11-${day}`);
  }
  assert.equal(wallDdMmm(wallStartOfWeek(wallOf(2026, 11, 29))), '23 Nov', 'Sunday belongs to the week that started the Monday before');
});
