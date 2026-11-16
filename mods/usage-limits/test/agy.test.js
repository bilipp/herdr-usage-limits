import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import agy from "../providers/agy.js";
import { NOW, MOD } from "./_util.js";

const T = (s) => Math.floor(Date.parse(s) / 1000);
const saved = (quota, extra = {}) => JSON.stringify({ at: NOW - 60, plan: "Antigravity Starter Quota", quota, ...extra });
const bucket = (remaining, reset) => ({ remaining_fraction: remaining, reset_time: reset, reset_in_seconds: 0 });
const LATER = new Date((NOW + 3 * 86400) * 1000).toISOString();

test("descriptor", () => {
  assert.deepEqual([agy.id, agy.name, agy.icon, agy.helper], ["agy", "Antigravity", "icons/antigravity.svg", "helpers/agy-limits.sh"]);
  assert.equal(agy.tint, undefined, "a coloured icon, drawn as it is");
});

test("quota buckets → Gemini first, then Claude/GPT, 5h before weekly; used = 1 − remaining", () => {
  const r = agy.parse(saved({
    "3p-weekly": bucket(1, LATER),
    "gemini-weekly": bucket(0.25, LATER),
    "gemini-5h": bucket(0.9, LATER),
  }), NOW);
  assert.equal(r.status, "ok");
  assert.equal(r.plan, "Starter");
  assert.equal(r.observedAt, NOW - 60, "as old as agy's last status line");
  assert.deepEqual(r.windows.map((w) => [w.id, w.short, w.long, w.percent, w.durationSec]), [
    ["gemini-5h", "Gemini 5h", "5-hour · Gemini", 10, 18000],
    ["gemini-weekly", "Gemini wk", "Weekly · Gemini", 75, 604800],
    ["3p-weekly", "Claude/GPT wk", "Weekly · Claude/GPT", 0, 604800],
  ]);
  assert.equal(r.windows[0].resetsAt, T(LATER));
});

test("a reset that has passed since it was saved → 0% and no reset time", () => {
  const r = agy.parse(saved({ "gemini-weekly": bucket(0.1, new Date((NOW - 5) * 1000).toISOString()) }), NOW);
  assert.deepEqual([r.windows[0].percent, r.windows[0].resetsAt], [0, null]);
});

test("no reset_time → at + reset_in_seconds", () => {
  const r = agy.parse(saved({ "gemini-5h": { remaining_fraction: 0.5, reset_in_seconds: 600 } }), NOW);
  assert.equal(r.windows[0].resetsAt, NOW - 60 + 600);
});

test("nothing saved yet → unavailable, says to open agy", () => {
  for (const text of ["", "\n", "garbage", JSON.stringify({ at: NOW })]) {
    const r = agy.parse(text, NOW);
    assert.equal(r.status, "unavailable");
    assert.match(r.message, /Open agy/);
  }
});

// ---- helpers ----

const helper = (name, args, env, input) =>
  spawnSync("sh", [join(MOD, "helpers", name), ...args], { env: { ...process.env, ...env }, input, encoding: "utf8", timeout: 10000 });

// What agy hands its status line: the conversation's details too, which must not be kept.
const payload = (quota) => JSON.stringify({
  email: "someone@example.com", cwd: "/secret/project", conversation_id: "c1", transcript_path: "/x.jsonl",
  model: { id: "Gemini", display_name: "Gemini" }, plan_tier: "Antigravity Starter Quota", quota,
});

test("status line hook: keeps quota, plan and time only, prints nothing", () => {
  const f = join(mkdtempSync(join(tmpdir(), "ul-agy-")), "sub", "antigravity.json");
  const r = helper("agy-statusline.sh", [], { HERDR_USAGE_AGY_CACHE: f }, payload({ "gemini-weekly": bucket(0.4, "2026-11-23T09:45:51Z") }));
  assert.deepEqual([r.status, r.stdout], [0, ""]);
  const s = JSON.parse(readFileSync(f, "utf8"));
  assert.deepEqual(Object.keys(s).sort(), ["at", "plan", "quota"]);
  assert.equal(s.quota["gemini-weekly"].remaining_fraction, 0.4);
  assert.doesNotMatch(readFileSync(f, "utf8"), /someone|secret|transcript/);
});

test("status line hook: an older reading never overwrites a newer one; same reset keeps the most used", () => {
  const f = join(mkdtempSync(join(tmpdir(), "ul-agy-")), "antigravity.json");
  const env = { HERDR_USAGE_AGY_CACHE: f };
  helper("agy-statusline.sh", [], env, payload({ "gemini-weekly": bucket(0.4, "2026-11-23T09:00:00Z") }));
  helper("agy-statusline.sh", [], env, payload({ "gemini-weekly": bucket(0.9, "2026-11-16T09:00:00Z") })); // an agy that saw last week
  assert.equal(JSON.parse(readFileSync(f, "utf8")).quota["gemini-weekly"].remaining_fraction, 0.4);
  helper("agy-statusline.sh", [], env, payload({ "gemini-weekly": bucket(0.7, "2026-11-23T09:00:00Z") })); // same week, older numbers
  assert.equal(JSON.parse(readFileSync(f, "utf8")).quota["gemini-weekly"].remaining_fraction, 0.4);
  helper("agy-statusline.sh", [], env, payload({ "gemini-weekly": bucket(0.2, "2026-11-23T09:00:00Z") }));
  assert.equal(JSON.parse(readFileSync(f, "utf8")).quota["gemini-weekly"].remaining_fraction, 0.2);
});

test("status line hook: input without quota leaves the file alone", () => {
  const f = join(mkdtempSync(join(tmpdir(), "ul-agy-")), "antigravity.json");
  const r = helper("agy-statusline.sh", [], { HERDR_USAGE_AGY_CACHE: f }, JSON.stringify({ model: {} }));
  assert.deepEqual([r.status, r.stdout, existsSync(f)], [0, "", false]);
});

test("limits helper: prints the saved file on one line; nothing saved → empty; agy missing → 127", () => {
  const f = join(mkdtempSync(join(tmpdir(), "ul-agy-")), "antigravity.json");
  const env = { HERDR_USAGE_AGY_CACHE: f, HERDR_USAGE_AGY_BIN: "sh" };
  assert.deepEqual([helper("agy-limits.sh", [], env).status, helper("agy-limits.sh", [], env).stdout], [0, ""]);
  writeFileSync(f, JSON.stringify({ at: 1, plan: null, quota: {} }, null, 2));
  assert.equal(helper("agy-limits.sh", [], env).stdout, '{  "at": 1,  "plan": null,  "quota": {}}\n');
  const missing = helper("agy-limits.sh", [], { HERDR_USAGE_AGY_CACHE: f, HERDR_USAGE_AGY_BIN: "/nonexistent/agy", HOME: mkdtempSync(join(tmpdir(), "ul-home-")) });
  assert.equal(missing.status, 127);
});
