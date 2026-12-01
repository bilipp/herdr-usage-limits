import { test } from "node:test";
import assert from "node:assert/strict";
import { bar, endTime, renderCard, visible } from "../lib/render.js";

const plain = (s) => s.replace(/\x1b\[[0-9;]*m/g, "");
const NOW = 1_800_000_000;

test("bar: used part, rest and the tick, at its width", () => {
  assert.equal(plain(bar(10, 0.5, 0.8, "ok")), "━━━━━───│─");
  assert.equal(plain(bar(4, 1, null, "hot")), "━━━━");
  assert.equal(plain(bar(4, 0, 1, "ok")), "───│"); // a tick at the end stays inside
  assert.equal(bar(0, 0.5, 0.5, "ok"), "");
});

const row = (over) => ({ id: "session", long: "5-hour", percent: "92%", level: "hot", fill: 0.92, tick: 0.5, hint: null, left: "38m", detail: "", ...over });
const limits = (over) => ({ providerId: "claude", name: "Claude", kind: "limits", plan: "Max", status: "updated just now", failed: false, dim: false, age: null, rows: [row()], folded: false, summary: row(), ...over });

test("renderCard: no line wider than asked", () => {
  const model = { groups: [limits(), { providerId: "pi", name: "Pi", kind: "spend", status: "", failed: false, today: "12k", week: "340k" }], empty: false };
  for (const width of [30, 50, 80]) {
    for (const l of renderCard({ model, width, now: NOW })) assert.ok(visible(l) <= width, `${visible(l)} > ${width}: ${plain(l)}`);
  }
});

test("renderCard: limits, spend, and the pace mark when usage runs ahead", () => {
  const model = { groups: [limits(), { providerId: "pi", name: "Pi", kind: "spend", status: "", failed: false, today: "12k", week: "340k" }], empty: false };
  const windows = { "claude:session": { id: "session", percent: 92, resetsAt: NOW + 2.5 * 3600, durationSec: 5 * 3600 } };
  const text = renderCard({ model, windows, width: 70, now: NOW }).map(plain).join("\n");
  assert.match(text, /Claude Max/);
  assert.match(text, /92%▲\s+38m/);
  assert.match(text, /12k \/ 340k/);
});

test("renderCard: a folded provider shows its tightest limit only", () => {
  const model = { groups: [limits({ folded: true, rows: [row(), row({ id: "weekly_all", long: "Weekly" })] })], empty: false };
  const text = renderCard({ model, width: 70, now: NOW }).map(plain).join("\n");
  assert.match(text, /▸ Claude/);
  assert.doesNotMatch(text, /Weekly/);
});

test("renderCard: the session block, and a failing provider's message", () => {
  const session = { title: "proj", who: "Claude Work", context: { text: "62%", detail: "124k of 200k", fill: 0.62, level: "ok" }, calls: "12 calls", compactions: "1 compaction", last: null };
  const model = { groups: [limits({ failed: true, status: "No reply from the claude CLI", rows: [] })], empty: false };
  const text = renderCard({ model, session, width: 70, now: NOW }).map(plain).join("\n");
  assert.match(text, /Session · proj\s+Claude Work/);
  assert.match(text, /62%\s+124k of 200k/);
  assert.match(text, /12 calls · 1 compaction/);
  assert.match(text, /No reply from the claude CLI/);
});

test("endTime: clock today, weekday this week, date beyond", () => {
  const at = (y, mo, d, h, mi) => new Date(y, mo, d, h, mi).getTime() / 1000;
  const now = at(2026, 11, 1, 10, 0); // Tue Dec 1, 10:00 local
  assert.equal(endTime(at(2026, 11, 1, 14, 30), now, "en-US"), "14:30");
  assert.equal(endTime(at(2026, 11, 3, 9, 5), now, "en-US"), "Thu 09:05");
  assert.equal(endTime(at(2026, 11, 8, 23, 0), now, "en-US"), "Dec 8 23:00");
  assert.equal(endTime(null, now, "en-US"), "");
});

test("renderCard: each limit shows when it resets", () => {
  const model = { groups: [limits()], empty: false };
  const windows = { "claude:session": { id: "session", percent: 92, resetsAt: NOW + 38 * 60, durationSec: 5 * 3600 } };
  const text = renderCard({ model, windows, width: 80, now: NOW }).map(plain).join("\n");
  assert.match(text, /38m\s+\S*\d\d:\d\d/);
});
