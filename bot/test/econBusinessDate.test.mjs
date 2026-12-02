import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildTodayMarkdown, buildTodayText, buildWeekText, buildWeekMarkdown,
  buildNextEventText, buildHolidaysMarkdown, buildExplainPlan, buildAiHeader,
} from '../src/econ/views.js';
import { formatJalaliDate } from '../src/econ/format.js';

const NativeDate = globalThis.Date;
const event = (date, name, importance = 'high') => ({
  date, event: name, event_fa: name, currency: 'USD', importance,
  status: 'upcoming', source: 'test', last_updated: date + 'T20:00:00Z',
});
function withClock(iso, fn) {
  const ms = new NativeDate(iso).getTime();
  globalThis.Date = class extends NativeDate {
    constructor(...args) { super(...(args.length ? args : [ms])); }
    static now() { return ms; }
  };
  try { return fn(); } finally { globalThis.Date = NativeDate; }
}

for (const [iso, day, previous] of [
  ['2026-12-01T22:34:00Z', '2026-12-02', '2026-12-01'],
  ['2026-12-02T04:05:00Z', '2026-12-02', '2026-12-01'],
  ['2026-03-08T22:34:00Z', '2026-03-09', '2026-03-08'],
  ['2026-11-01T22:34:00Z', '2026-11-02', '2026-11-01'],
]) {
  test(`explicit scheduled time selects the Tehran heading and calendar day: ${iso}`, () => {
    const events = [event(previous, 'PREVIOUS_ONLY'), event(day, 'CURRENT_ONLY')];
    const now = new NativeDate(iso);
    // Deliberately different system date: scheduled rendering must use its argument.
    withClock('2027-01-15T12:00:00Z', () => {
      for (const text of [buildTodayText(events, now), buildTodayMarkdown(events, null, [], 0, now)]) {
        assert.ok(text.includes(formatJalaliDate(day)));
        assert.ok(text.includes('CURRENT_ONLY'));
        assert.ok(!text.includes('PREVIOUS_ONLY'));
      }
    });
  });
}

test('all default today and rolling calendar views use Tehran after local midnight', () => {
  withClock('2026-12-01T22:34:00Z', () => {
    const events = [event('2026-12-01', 'PREVIOUS_ONLY'), event('2026-12-02', 'CURRENT_ONLY')];
    for (const text of [buildTodayText(events), buildTodayMarkdown(events),
      buildWeekText(events), buildWeekMarkdown(events), buildNextEventText(events)]) {
      assert.ok(text.includes('CURRENT_ONLY'));
      assert.ok(!text.includes('PREVIOUS_ONLY'));
    }
    const holidays = [{ date: '2026-12-01', name: 'OLD_HOLIDAY' }, { date: '2026-12-02', name: 'TODAY_HOLIDAY' }];
    const text = buildHolidaysMarkdown(holidays);
    assert.ok(text.includes('امروز تعطیل بانکی است'));
    assert.ok(text.includes('TODAY_HOLIDAY'));
    assert.ok(!text.includes('OLD_HOLIDAY'));
    const week = buildWeekMarkdown(events, null, holidays);
    assert.ok(!week.includes('OLD_HOLIDAY'));
    const plan = buildExplainPlan(events, holidays);
    assert.equal(plan.rows.length, 1);
    assert.equal(plan.rows[0].en, 'CURRENT_ONLY');
    assert.ok(plan.context.includes(formatJalaliDate('2026-12-02')));
    assert.ok(buildAiHeader().includes(formatJalaliDate('2026-12-02')));
  });
});

test('previous day important events do not populate an empty current day', () => {
  const now = new NativeDate('2026-12-01T22:34:00Z');
  const events = [event('2026-12-01', 'PREVIOUS_ONLY'), event('2026-12-02', 'LOW_ONLY', 'low')];
  for (const text of [buildTodayText(events, now), buildTodayMarkdown(events, null, [], 0, now)]) {
    assert.ok(text.includes(formatJalaliDate('2026-12-02')));
    assert.ok(!text.includes('PREVIOUS_ONLY'));
    assert.ok(!text.includes('LOW_ONLY'));
    assert.ok(text.includes('رویداد مهم'));
  }
});

test('scheduled day also selects holidays and preserves reserved character budget', () => {
  const now = new NativeDate('2026-12-01T22:34:00Z');
  const holiday = [{ date: '2026-12-02', name: 'TODAY_HOLIDAY' }];
  assert.ok(buildTodayMarkdown([], null, holiday, 0, now).includes('TODAY_HOLIDAY'));
  const events = Array.from({ length: 60 }, (_, i) => event('2026-12-02', 'Long economic event name '.repeat(3) + i));
  const normal = buildTodayMarkdown(events, null, [], 0, now);
  const reserved = buildTodayMarkdown(events, null, [], 1200, now);
  assert.ok(reserved.length < normal.length);
  assert.ok(reserved.length + 1200 <= 4096);
});

test('scheduled summaries omit countdowns and freeze an absolute Tehran update timestamp', () => {
  withClock('2026-12-02T03:45:00Z', () => {
    const now = new Date();
    const events = [{ ...event('2026-12-02', 'MORNING_EVENT'), time: '10:00', last_updated: '2026-12-02T03:40:00Z' }];
    const interactive = buildTodayMarkdown(events, null, [], 0, now);
    const scheduled = buildTodayMarkdown(events, null, [], 0, now, { scheduled: true });
    assert.ok(interactive.includes('⏳'), 'interactive countdown remains');
    assert.ok(!scheduled.includes('⏳'), 'scheduled countdown is omitted');
    const expected = new Intl.DateTimeFormat('fa-IR', {
      timeZone: 'Asia/Tehran', year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
    }).format(new Date(events[0].last_updated));
    assert.ok(scheduled.endsWith('ℹ️ آخرین بروزرسانی: ' + expected + ' (به وقت تهران)'));
    assert.ok(!interactive.includes(expected), 'interactive update label stays relative');
    withClock('2026-12-02T06:00:00Z', () => {
      assert.equal(buildTodayMarkdown(events, null, [], 0, now, { scheduled: true }), scheduled);
    });
  });
});
