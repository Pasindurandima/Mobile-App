import { addMonths, dueStatus, dueText, monthGrid, outstandingCents, worstStatus } from '../src/lib/due';
import { daysBetween, formatDate, formatMonth } from '../src/lib/dates';

const today = '2026-12-12';
const inv = (due_date: string | null, outstanding: number, paid_amount = 0) => ({ due_date, outstanding, paid_amount });

describe('dueStatus', () => {
  test('a fully paid invoice is never overdue', () => {
    expect(dueStatus(inv('2026-01-01', 0, 500), today)).toBe('paid');
    expect(dueText(inv('2026-01-01', 0, 500), today)).toBe('Fully paid');
  });
  test('overdue starts the day after the due date', () => {
    expect(dueStatus(inv('2026-12-11', 10), today)).toBe('overdue');
    expect(dueStatus(inv('2026-12-12', 10), today)).toBe('due_soon');
  });
  test('a partly paid invoice past its due date is still overdue', () => expect(dueStatus(inv('2026-12-01', 10, 90), today)).toBe('overdue'));
  test('due soon covers 3 days', () => {
    expect(dueStatus(inv('2026-12-15', 10), today)).toBe('due_soon');
    expect(dueStatus(inv('2026-12-16', 10), today)).toBe('unpaid');
    expect(dueStatus(inv('2026-12-16', 10, 5), today)).toBe('partial');
  });
  test('no due date is never overdue', () => {
    expect(dueStatus(inv(null, 10), today)).toBe('unpaid');
    expect(dueText(inv(null, 10), today)).toBe('No due date');
  });
});

test('dueText counts days, also across a year end', () => {
  expect(dueText(inv('2026-12-11', 1), today)).toBe('1 day overdue');
  expect(dueText(inv('2026-12-02', 1), today)).toBe('10 days overdue');
  expect(dueText(inv('2026-12-12', 1), today)).toBe('Due today');
  expect(dueText(inv('2027-01-01', 1), today)).toBe('Due in 20 days');
  expect(daysBetween('2028-02-28', '2028-03-01')).toBe(2);
});

test('totals are exact and the most urgent status wins', () => {
  expect(outstandingCents([inv(null, 0.1), inv(null, 0.2)])).toBe(30);
  expect(worstStatus(['paid', 'partial', 'overdue'])).toBe('overdue');
});

test('month grid starts on Monday and holds every day', () => {
  const g = monthGrid('2026-12'); // 1 Dec 2026 is a Tuesday
  expect(g[0].slice(0, 2)).toEqual([null, '2026-12-01']);
  expect(g.flat().filter(Boolean)).toHaveLength(31);
  expect(g.every((w) => w.length === 7)).toBe(true);
  expect(monthGrid('2028-02').flat().filter(Boolean)).toHaveLength(29);
  expect(addMonths('2026-12', 1)).toBe('2027-01');
  expect(addMonths('2026-01', -1)).toBe('2025-12');
});

test('date labels', () => {
  expect(formatDate('2026-12-05')).toBe('5 Dec 2026');
  expect(formatDate(null)).toBe('');
  expect(formatMonth('2026-12')).toBe('Dec 2026');
});
