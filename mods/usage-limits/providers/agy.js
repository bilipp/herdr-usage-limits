// Antigravity (agy): the quota agy gives its status line, saved by helpers/agy-statusline.sh
// (installed as agy's statusLine) and printed by helpers/agy-limits.sh. Nothing here sees a
// token. The numbers are as fresh as agy's last status line: observedAt is when it was saved,
// so an old reading shows dimmed.
import { makeWindow, okReport, unavailableReport, toEpoch, jsonLines } from "../lib/report.js";

const SOURCE = "agy status line";
const HOUR = 3600;
const WEEK = 7 * 24 * HOUR;

// agy's quota buckets: gemini-* for Gemini models, 3p-* for Claude and GPT through Antigravity.
const GROUPS = { gemini: "Gemini", "3p": "Claude/GPT" };
const SPANS = { "5h": ["5h", "5-hour", 5 * HOUR], weekly: ["wk", "Weekly", WEEK] };
const ORDER = ["gemini-5h", "gemini-weekly", "3p-5h", "3p-weekly"];

function windowFrom(key, b, at, now) {
  const [group, span] = key.split(/-(.*)/s);
  const [short, long, durationSec] = SPANS[span] ?? [span ?? key, span ?? key, null];
  const name = GROUPS[group] ?? group;
  let resetsAt = toEpoch(b.reset_time) ?? (b.reset_in_seconds != null ? at + Number(b.reset_in_seconds) : null);
  let percent = (1 - Number(b.remaining_fraction ?? 1)) * 100;
  if (resetsAt != null && resetsAt <= now) { percent = 0; resetsAt = null; } // reset since it was saved
  return makeWindow({ id: key, short: `${name} ${short}`, long: `${long} · ${name}`, percent, resetsAt, durationSec });
}

const rank = (k) => (ORDER.includes(k) ? ORDER.indexOf(k) : ORDER.length);

export function parse(text, now) {
  const saved = jsonLines(text).find((m) => m.quota && typeof m.quota === "object");
  if (!saved) return unavailableReport(SOURCE, "Open agy once to see its limits", now);
  const at = Number.isFinite(saved.at) ? saved.at : now;
  const windows = Object.keys(saved.quota)
    .filter((k) => saved.quota[k] && saved.quota[k].remaining_fraction != null)
    .sort((a, b) => rank(a) - rank(b) || a.localeCompare(b))
    .map((k) => windowFrom(k, saved.quota[k], at, now));
  if (windows.length === 0) return unavailableReport(SOURCE, "No limits in agy's quota", now);
  const plan = typeof saved.plan === "string" ? saved.plan.replace(/^Antigravity\s+/i, "").replace(/\s+Quota$/i, "") : null;
  return okReport(SOURCE, now, windows, plan || null, Math.min(at, now));
}

export default {
  id: "agy",
  name: "Antigravity",
  icon: "icons/antigravity.svg",
  helper: "helpers/agy-limits.sh",
  parse,
};
