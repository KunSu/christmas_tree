import { expect, test } from '@playwright/test';
import { EVENTS, GENERAL_RULES, GROUPS, METRICS } from '../src/dashboard/catalog';

/**
 * The catalog is text only, but it is the single source the sidebar, ⌘K
 * search, hover cards and the 指标定义 / 记录接入 screens render from. These
 * checks keep it internally consistent and free of the metrics document's
 * internal codes, which must never leak into product UI or code.
 */

// The shape of the metrics document's internal codes: one capital letter
// with one or two digits right after it, standing alone as a word, or a
// capital letter, a middle dot, then a digit. Deliberately does not match
// "3D", "UV", "7 天" or similar: those have no capital-then-digit (or
// capital-dot-digit) adjacency.
const METRIC_OR_PRIORITY_CODE = /\b[A-Z]\d{1,2}\b|[A-Z]·\d/;

function allText(): string[] {
  const texts: string[] = [];
  for (const m of METRICS) {
    texts.push(m.name, m.anchor, m.definition, m.source, ...m.caveats);
  }
  for (const e of EVENTS) {
    texts.push(e.label, e.side);
  }
  for (const r of GENERAL_RULES) {
    texts.push(r.term, r.text);
  }
  for (const g of GROUPS) {
    texts.push(g.label, g.question);
  }
  return texts;
}

test('no TODO is left in any metric', () => {
  for (const m of METRICS) {
    expect(m.definition, `${m.key}.definition`).not.toBe('TODO');
    expect(m.source, `${m.key}.source`).not.toBe('TODO');
  }
});

test('metric keys are unique', () => {
  const keys = METRICS.map((m) => m.key);
  expect(new Set(keys).size).toBe(keys.length);
});

test('anchors are unique within a group', () => {
  const byGroup = new Map<string, string[]>();
  for (const m of METRICS) {
    const anchors = byGroup.get(m.group) ?? [];
    anchors.push(m.anchor);
    byGroup.set(m.group, anchors);
  }
  for (const [group, anchors] of byGroup) {
    expect(new Set(anchors).size, `anchors in ${group}`).toBe(anchors.length);
  }
});

test('event keys are unique', () => {
  const keys = EVENTS.map((e) => e.key);
  expect(new Set(keys).size).toBe(keys.length);
});

test('every event has a plain-words label and a side', () => {
  const sides = new Set(['浏览器', '服务端', '数据库']);
  for (const e of EVENTS) {
    expect(e.label.length, `${e.key}.label`).toBeGreaterThan(0);
    expect(sides.has(e.side), `${e.key}.side "${e.side}"`).toBe(true);
  }
});

test('now that Events are recorded, nothing says they still have to be added or are all pending', () => {
  for (const m of METRICS) {
    for (const text of [m.definition, m.source, ...m.caveats]) expect(text, m.key).not.toMatch(/需要新增|还没接入/);
  }
  // Whether an Event arrives is the 记录接入 screen's live reading, not a fixed field.
  for (const e of EVENTS) expect(Object.keys(e).sort(), e.key).toEqual(['key', 'label', 'side']);
});

test('pin_result covers the PIN box being shown as well as the answer', () => {
  expect(EVENTS.find((e) => e.key === 'pin_result')?.label).toMatch(/显示/);
});

test('every waitsFor event exists in EVENTS', () => {
  const known = new Set(EVENTS.map((e) => e.key));
  for (const m of METRICS) {
    for (const key of m.waitsFor) {
      expect(known.has(key), `${m.key} waits for unknown event "${key}"`).toBe(true);
    }
  }
});

test('pending metrics wait for at least one event; ready metrics wait for none', () => {
  for (const m of METRICS) {
    if (m.dataState === 'pending') {
      expect(m.waitsFor.length, `${m.key} is pending`).toBeGreaterThan(0);
    } else {
      expect(m.waitsFor.length, `${m.key} is ready`).toBe(0);
    }
  }
});

test('general rules cover every term the glossary promises, each with text', () => {
  const terms = GENERAL_RULES.map((r) => r.term);
  expect(terms).toEqual([
    '时区与窗口',
    'UV',
    'PV',
    'CTR',
    '环境',
    '内部流量',
    '测试账号',
    'Bot',
    'Host',
    '设备',
  ]);
  for (const rule of GENERAL_RULES) {
    expect(rule.text.length, `${rule.term}.text`).toBeGreaterThan(0);
  }
});

test('no metric or priority code appears anywhere in catalog text', () => {
  for (const text of allText()) {
    const match = text.match(METRIC_OR_PRIORITY_CODE);
    expect(match, `found "${match?.[0]}" in "${text}"`).toBeNull();
  }
});
