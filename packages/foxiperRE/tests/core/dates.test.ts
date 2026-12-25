import { expect, test } from 'vitest';
import { daysBetween, resolvePhrase } from '../../src/core/dates.ts';

const MON = '2026-01-05';
test.each([
  ['by Friday', '2026-01-09'], ['next Friday', '2026-01-16'], ['tomorrow morning', '2026-01-06'], ['tmrw', '2026-01-06'], ['by end of february', '2026-02-28'], ['Monday', '2026-01-12'], ['tonight', MON],
  ['in two weeks', '2026-01-19'], ['in a couple of days', '2026-01-07'], ['before Jan 20', '2026-01-20'], ['the 3rd', '2026-02-03'], ['1/31', '2026-01-31'],
  ['Dec 1', '2026-12-01'], ['end of the week', '2026-01-09'], ['end of the month', '2026-01-31'], ['next week', '2026-01-12'], ['Thursday', '2026-01-08'], ['Tues', '2026-01-06'],
])('%s', (p, want) => expect(resolvePhrase(p, MON)).toBe(want));
test.each(['soon', 'whenever', 'Feb 30', '13/45', 'this month maybe', ''])('does not guess at "%s"', p => expect(resolvePhrase(p, MON)).toBeNull());
test('month ends clamp', () => expect(resolvePhrase('in a month', '2026-01-31')).toBe('2026-02-28'));
test('a clock change does not lose a day', () => expect(daysBetween('2026-03-07', '2026-03-09')).toBe(2));
