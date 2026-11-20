import { test } from "node:test";
import assert from "node:assert/strict";
import { PROVIDERS, claudeAccountAt, claudeAccounts, claudeConfigDirs, configureProviders, providersFor } from "../providers/index.js";
import { barModel, cardModel } from "../lib/view.js";
import { sessionView } from "../lib/session.js";
import { effectivePrefs } from "../lib/prefs.js";
import { NOW, claudeReply } from "./_util.js";

const TWO = { claudeAccounts: [{ configDir: "~/.claude" }, { configDir: "~/.claude-work" }] };

test("no accounts → the four default providers, one Claude from Herdr's environment", () => {
  for (const props of [undefined, {}, { claudeAccounts: [] }, { claudeAccounts: "nope" }, { claudeAccounts: [{}, { configDir: "" }] }]) {
    const ps = providersFor(props);
    assert.deepEqual(ps.map((p) => p.id), ["claude", "codex", "agy", "opencode", "pi"]);
    assert.equal(ps[0].args, undefined);
    assert.deepEqual(claudeConfigDirs(ps), []);
  }
});

test("two accounts → two Claude providers first, ids and names from the folder", () => {
  const ps = providersFor(TWO);
  assert.deepEqual(ps.map((p) => [p.id, p.name]), [["claude", "Claude"], ["claude-work", "Claude Work"], ["codex", "Codex"], ["agy", "Antigravity"], ["opencode", "OpenCode"], ["pi", "Pi"]]);
  assert.deepEqual(ps.slice(0, 2).map((p) => p.args), [["~/.claude"], ["~/.claude-work"]]);
  assert.equal(ps[1].helper, "helpers/claude-usage.sh");
  assert.equal(ps[1].parse(claudeReply({ limits: [{ kind: "session", percent: 40, resets_at: null }] }), NOW).windows[0].percent, 40);
  assert.deepEqual(claudeConfigDirs(ps), ["~/.claude", "~/.claude-work"]);
});

test("explicit id and name win; duplicates and option-looking dirs are dropped", () => {
  const as = claudeAccounts([
    { configDir: "~/.claude-work", id: "work", name: "Innoloft" },
    { configDir: "~/.claude-work", id: "work" },
    { configDir: "--help" },
    { configDir: "/opt/claude-home" },
  ]);
  assert.deepEqual(as, [
    { id: "work", name: "Innoloft", configDir: "~/.claude-work" },
    { id: "claude-home", name: "Claude Home", configDir: "/opt/claude-home" },
  ]);
});

test("configureProviders swaps the live list the views use by default", () => {
  try {
    configureProviders(TWO);
    assert.deepEqual(PROVIDERS.map((p) => p.id).slice(0, 2), ["claude", "claude-work"]);
    const report = (pct) => ({ status: "ok", plan: "max", observedAt: NOW, source: "t", windows: [{ id: "session", short: "5h", long: "5-hour", percent: pct, resetsAt: null, durationSec: null }] });
    const st = { claude: { report: report(10), lastGood: null, installed: true }, "claude-work": { report: report(70), lastGood: null, installed: true } };
    const bar = barModel(st, effectivePrefs(), NOW);
    assert.deepEqual(bar.groups.slice(0, 2).map((g) => [g.providerId, g.name, g.segments.length]), [["claude", "Claude", 1], ["claude-work", "Claude Work", 1]]);
  } finally {
    configureProviders(undefined);
  }
  assert.deepEqual(PROVIDERS.map((p) => p.id), ["claude", "codex", "agy", "opencode", "pi"]);
});

test("the account in use: found by its place, marked on the bar and in the panel, named in the session", () => {
  const ps = providersFor(TWO);
  assert.equal(claudeAccountAt(2, ps).id, "claude-work");
  assert.equal(claudeAccountAt(1, ps).id, "claude");
  assert.equal(claudeAccountAt(3, ps), null);
  assert.equal(claudeAccountAt(1, providersFor(undefined)), null);
  const report = { status: "ok", plan: "max", observedAt: NOW, source: "t", windows: [{ id: "session", short: "5h", long: "5-hour", percent: 10, resetsAt: null, durationSec: null }] };
  const st = { claude: { report, lastGood: null, installed: true }, "claude-work": { report, lastGood: null, installed: true } };
  const bar = barModel(st, effectivePrefs(), NOW, ps, "claude-work");
  assert.deepEqual(bar.groups.slice(0, 2).map((g) => [g.providerId, g.active === true]), [["claude", false], ["claude-work", true]]);
  const card = cardModel(st, NOW, ps, effectivePrefs(), "claude-work");
  assert.deepEqual(card.groups.slice(0, 2).map((g) => [g.providerId, g.active === true]), [["claude", false], ["claude-work", true]]);
  const v = sessionView({ app: "claude", tokens: 5, window: null, calls: 1, compactions: 0, last: null, account: "Claude Work" }, "x");
  assert.equal(v.who, "Claude Work");
});
