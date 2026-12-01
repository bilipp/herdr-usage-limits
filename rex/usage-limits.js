#!/usr/bin/env node
// Usage limits for Rex: the herdr mod's hover card, drawn in a terminal.
//
// Rex has no status bar a script can draw in, so init.lua opens this in a floating pane
// (toggled by a key). The providers, helpers and view model are the mod's own, unchanged:
// this file only runs the helpers, keeps their results, and draws the card.
//
//   node usage-limits.js [--block BLOCK_ID] [--once]
//
// --block: the terminal whose agent session to show (init.lua passes the focused one).
// --once:  print the card once, after fetching what's due, and exit (no keys, no redraw).
//
// Readings are cached in $XDG_CACHE_HOME/rex-usage-limits (or ~/.cache/...), shared by every
// copy, so opening the pane again shows the last numbers at once and doesn't re-run the CLIs
// before they're due. Settings: ~/.config/rex/usage-limits.json, optional:
//   { "claudeAccounts": [{ "configDir": "~/.claude" }, { "configDir": "~/.claude-work" }],
//     "prefs": { "panelHidden": ["pi"], "folded": ["codex"] } }
import { execFile } from "node:child_process";
import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { PROVIDERS, claudeAccountAt, claudeConfigDirs, configureProviders } from "../mods/usage-limits/providers/index.js";
import { cardModel, wanted } from "../mods/usage-limits/lib/view.js";
import { effectivePrefs, inPanel, toggleFolded } from "../mods/usage-limits/lib/prefs.js";
import { sessionView } from "../mods/usage-limits/lib/session.js";
import { sessionReadResult } from "../mods/usage-limits/lib/session-binding.js";
import { nextState } from "../mods/usage-limits/lib/state.js";
import { errorReport } from "../mods/usage-limits/lib/report.js";
import { FOOTER, renderCard, style } from "./lib/render.js";

const MOD_DIR = join(dirname(fileURLToPath(import.meta.url)), "..", "mods", "usage-limits");
const FETCH_EVERY = 5 * 60;       // s, as in the mod
const MISSING_EVERY = 60 * 60;    // s, not-installed providers
const REFRESH_COOLDOWN = 30;      // s
const HELPER_TIMEOUT = 60 * 1000; // ms, limits helpers have their own 15 s deadlines
const SPEND_TIMEOUT = 15 * 1000;  // ms
const SESSION_TIMEOUT = 15 * 1000;
const SESSION_EVERY = 10 * 1000;  // ms
const AGENTS = { "claude-code": "claude", claude: "claude", codex: "codex", opencode: "opencode", pi: "pi" };

const now = () => Math.floor(Date.now() / 1000);
const args = process.argv.slice(2);
const argValue = (name) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : null; };
const BLOCK = argValue("--block");
const ONCE = args.includes("--once");

const CONFIG_FILE = join(process.env.XDG_CONFIG_HOME || join(homedir(), ".config"), "rex", "usage-limits.json");
const CACHE_DIR = join(process.env.XDG_CACHE_HOME || join(homedir(), ".cache"), "rex-usage-limits");
const STATE_FILE = join(CACHE_DIR, "state.json");
const PREFS_FILE = join(CACHE_DIR, "prefs.json");

const readJson = (file) => { try { return JSON.parse(readFileSync(file, "utf8")); } catch { return null; } };
function writeJson(file, value) {
  try {
    mkdirSync(dirname(file), { recursive: true });
    const tmp = `${file}.${process.pid}`;
    writeFileSync(tmp, JSON.stringify(value));
    renameSync(tmp, file); // whole or not at all: other copies read it too
  } catch { /* a cache: losing a write only costs a re-fetch */ }
}

const config = readJson(CONFIG_FILE) ?? {};
configureProviders(config);

// Folds made here are saved apart from the config file, which stays the person's own.
const savedPrefs = () => readJson(PREFS_FILE);
const prefs = () => effectivePrefs(savedPrefs() ?? config.prefs);

// { states: { providerId: ProviderState }, lastFetch: { providerId: epoch s }, refreshAt }
// Re-read before every write: another copy may have fetched something meanwhile.
const loadCache = () => ({ states: {}, lastFetch: {}, refreshAt: 0, ...(readJson(STATE_FILE) ?? {}) });
function updateCache(fn) {
  const c = loadCache();
  fn(c);
  writeJson(STATE_FILE, c);
  return c;
}

// { code, stdout } whatever the exit status, like Herdr's exec. Rejects only when it
// couldn't start or ran past its deadline.
function run(bin, argv, timeout) {
  return new Promise((resolve, reject) => {
    execFile(bin, argv, { timeout, maxBuffer: 8 * 1024 * 1024, killSignal: "SIGKILL" }, (err, stdout) => {
      if (err && err.killed) return reject(new Error(`timed out after ${Math.round(timeout / 1000)} s`));
      if (err && typeof err.code !== "number") return reject(err);
      resolve({ code: err ? err.code : 0, stdout: String(stdout ?? "") });
    });
  });
}

const busy = new Set();
async function fetchProvider(p) {
  if (busy.has(p.id)) return;
  busy.add(p.id);
  updateCache((c) => { c.lastFetch[p.id] = now(); });
  const spend = p.kind === "spend";
  let report = null;
  let installed = true;
  try {
    const r = await run("sh", [join(MOD_DIR, p.helper), ...(p.args ?? [])], spend ? SPEND_TIMEOUT : HELPER_TIMEOUT);
    if (r.code === 127) installed = false;
    else if (spend && r.code !== 0) report = errorReport(p.helper, `Couldn't count ${p.name} tokens`, now());
    else report = p.parse(r.stdout, now());
  } catch (e) {
    report = errorReport(p.helper, String(e?.message ?? e), now());
  }
  busy.delete(p.id);
  updateCache((c) => {
    const prev = c.states[p.id] ?? { report: null, lastGood: null, installed: null };
    c.states[p.id] = nextState(prev, report, installed);
  });
  draw();
}

// Fetch whatever is due and wanted, as the mod does every minute.
function fetchDue(force = false) {
  const c = loadCache();
  const p0 = prefs();
  const jobs = [];
  for (const p of PROVIDERS) {
    if (!wanted(p0, p, c.states)) continue;
    const every = c.states[p.id]?.installed === false ? MISSING_EVERY : FETCH_EVERY;
    if (force || now() - (c.lastFetch[p.id] ?? 0) >= every) jobs.push(fetchProvider(p));
  }
  return Promise.all(jobs);
}

function refresh() {
  const c = loadCache();
  if (now() - (c.refreshAt ?? 0) < REFRESH_COOLDOWN) return;
  updateCache((x) => { x.refreshAt = now(); });
  fetchDue(true);
}

// The session in the terminal --block names: Rex reports the agent (program_status) and
// its process (process); session.sh turns that process into numbers.
let session = null;      // sessionView() or null
let sessionNote = null;  // why there's no session block, when there's something to say
let account = null;      // the Claude provider that session runs on, with several accounts
let sessionBusy = false;

const rexCall = async (method) => JSON.parse((await run("rex", ["do", "-b", BLOCK, method], SESSION_TIMEOUT)).stdout);

async function readSession() {
  if (!BLOCK || sessionBusy || !inPanel(prefs(), "session")) return;
  sessionBusy = true;
  let next = null;
  let note = null;
  let acct = null;
  try {
    const status = await rexCall("com.superlogical.terminal.program_status");
    const rec = (status.records ?? []).find((r) => AGENTS[r.effective_app ?? r.app]);
    const app = rec ? AGENTS[rec.effective_app ?? rec.app] : null;
    if (app) {
      const proc = await rexCall("com.superlogical.terminal.process");
      const pid = proc.foreground?.pid ?? rec.owner?.pid;
      const cwd = proc.foreground?.cwd ?? "";
      const argv = [join(MOD_DIR, "helpers", "session.sh"), app, String(pid)];
      if (app === "claude") argv.push(...claudeConfigDirs());
      const r = await run("sh", argv, SESSION_TIMEOUT);
      const result = sessionReadResult(r, app, null, pid, basename(cwd));
      acct = result.account != null ? claudeAccountAt(result.account) : null;
      let s = result.session;
      if (s && acct) s = { ...s, data: { ...s.data, account: acct.name } };
      next = s ? sessionView(s.data, s.title) : null;
      if (!next && result.choices) note = "Several Codex conversations share this process: can't tell which is yours.";
    }
  } catch {
    next = null; // another session's numbers would be worse than none
  }
  sessionBusy = false;
  session = next;
  sessionNote = note;
  account = acct;
  draw();
}

// Window per "<providerId>:<windowId>", for the pace mark.
function windowIndex(states) {
  const out = {};
  for (const [id, st] of Object.entries(states)) {
    const r = st?.report?.status === "ok" ? st.report : st?.lastGood;
    for (const w of r?.windows ?? []) out[`${id}:${w.id}`] = w;
  }
  return out;
}

let lastModel = null;
function frame() {
  const { states } = loadCache();
  const p = prefs();
  const model = cardModel(states, now(), PROVIDERS, p, account?.id ?? null);
  lastModel = model;
  // One column short of the edge: a line filling it would leave the cursor pending a wrap,
  // and the clear-to-end that follows would erase its last character.
  const width = Math.min((process.stdout.columns || 80) - 1, 90);
  const lines = renderCard({ model, session, sessionNote, windows: windowIndex(states), width, now: now(), busy: busy.size > 0 });
  const working = busy.size ? style.dim(`  reading ${[...busy].join(", ")}…`) : "";
  return { lines, footer: FOOTER + working };
}

function draw() {
  if (ONCE) return;
  const { lines, footer } = frame();
  const rows = process.stdout.rows || 40;
  const body = lines.slice(0, Math.max(1, rows - 2));
  // Home, then each line clearing to its end, then clear below: no flicker.
  let out = "\x1b[H";
  for (const l of body) out += `${l}\x1b[K\r\n`;
  out += "\x1b[J";
  out += `\x1b[${rows};1H${footer}\x1b[K`;
  process.stdout.write(out);
}

function toggleFold(n) {
  const g = lastModel?.groups[n];
  if (!g || g.kind !== "limits") return;
  writeJson(PREFS_FILE, toggleFolded(prefs(), g.providerId));
  draw();
}

function quit() {
  process.stdout.write("\x1b[?25h\x1b[?1049l");
  process.exit(0);
}

if (ONCE) {
  await Promise.all([fetchDue(), readSession()]);
  const { lines } = frame();
  process.stdout.write(`${lines.join("\n")}\n`);
  process.exit(0);
}

process.stdout.write("\x1b[?1049h\x1b[?25l"); // own screen, no cursor
process.on("SIGTERM", quit);
process.on("SIGHUP", quit);
process.stdout.on("resize", draw);
if (process.stdin.isTTY) {
  process.stdin.setRawMode(true);
  process.stdin.setEncoding("utf8");
  process.stdin.on("data", (key) => {
    if (key === "q" || key === "\x1b" || key === "\x03") quit();
    else if (key === "r") refresh();
    else if (/^[1-9]$/.test(key)) toggleFold(Number(key) - 1);
  });
}

draw();
fetchDue();
readSession();
setInterval(() => { fetchDue(); draw(); }, 60 * 1000); // countdowns and pace move every minute
setInterval(readSession, SESSION_EVERY);
