// The hover card as terminal text. Pure: takes cardModel()/sessionView() output and a width,
// returns lines with ANSI colors. No Rex, no I/O.
import { pace } from "../../mods/usage-limits/lib/format.js";

const ESC = "\x1b[";
const paint = (code, s) => (s === "" ? s : `${ESC}${code}m${s}${ESC}0m`);
export const style = {
  bold: (s) => paint("1", s),
  dim: (s) => paint("2", s),
  accent: (s) => paint("36", s),
  ok: (s) => paint("32", s),
  warn: (s) => paint("33", s),
  hot: (s) => paint("31", s),
  tick: (s) => paint("1;37", s),
};
const LEVEL = { ok: style.ok, warn: style.warn, hot: style.hot };

// Visible width: ANSI codes take none.
export const visible = (s) => s.replace(/\x1b\[[0-9;]*m/g, "").length;
const pad = (s, w) => s + " ".repeat(Math.max(0, w - visible(s)));
const padStart = (s, w) => " ".repeat(Math.max(0, w - visible(s))) + s;
function cut(s, w) {
  if (s.length <= w) return s;
  return w <= 1 ? s.slice(0, w) : `${s.slice(0, w - 1)}…`;
}
// left … right on one line of width w; right wins when they don't both fit.
function spread(left, right, w) {
  const gap = w - visible(left) - visible(right);
  return gap >= 1 ? left + " ".repeat(gap) + right : right ? padStart(right, w) : left;
}

// A bar of width cells: used part in the level's color, the rest dim, and the tick
// (how much of the window's time has passed) as a bright │ over whatever is under it.
export function bar(width, fill, tick, level) {
  if (width <= 0) return "";
  const used = Math.round(width * (fill ?? 0));
  const at = tick == null ? -1 : Math.min(width - 1, Math.round(width * tick));
  let out = "";
  for (let i = 0; i < width; i++) {
    if (i === at) out += style.tick("│");
    else if (i < used) out += (LEVEL[level] ?? style.ok)("━");
    else out += style.dim("─");
  }
  return out;
}

const PCT_W = 4;
const LEFT_W = 7;
const END_W = 12; // "Thu 14:30", "Dec 8 14:30", with a gap before it

const DAY = 86400;
const midnight = (sec) => { const d = new Date(sec * 1000); d.setHours(0, 0, 0, 0); return d.getTime() / 1000; };

// When a limit resets, in local time: "14:30" today, "Thu 14:30" within the week,
// "Dec 8 14:30" beyond it (a weekday alone would be ambiguous then).
export function endTime(resetsAt, now, locale) {
  if (resetsAt == null) return "";
  const d = new Date(resetsAt * 1000);
  const time = d.toLocaleTimeString(locale, { hour: "2-digit", minute: "2-digit", hour12: false });
  const days = Math.round((midnight(resetsAt) - midnight(now)) / DAY);
  if (days <= 0) return time;
  if (days < 7) return `${d.toLocaleDateString(locale, { weekday: "short" })} ${time}`;
  return `${d.toLocaleDateString(locale, { month: "short", day: "numeric" })} ${time}`;
}

// One limit: name, bar, percent, time to reset and when that is, and a mark when usage
// runs ahead of the time.
function limitLine(r, width, nameW, window, now) {
  const pct = r.percent === "—" ? style.dim("—") : (LEVEL[r.level] ?? style.ok)(r.percent);
  const ahead = window && pace(window, now)?.verdict === "ahead" ? style.warn("▲") : " ";
  // The reset time goes first when the pane is too narrow for it and a usable bar.
  const room = width - nameW - PCT_W - LEFT_W - 6;
  const endW = room - END_W >= 6 ? END_W : 0;
  const barW = Math.max(0, Math.min(30, room - endW));
  const name = pad(cut(r.long, nameW), nameW);
  if (r.detail) return `  ${name} ${style.dim(r.detail)}`;
  const end = endW ? padStart(style.dim(endTime(window?.resetsAt, now)), endW) : "";
  return `  ${name} ${bar(barW, r.fill, r.tick, r.level)} ${padStart(pct, PCT_W)}${ahead}${padStart(style.dim(r.left), LEFT_W)}${end}`;
}

function header(g, index, width) {
  const num = index < 9 ? style.dim(`${index + 1} `) : "  ";
  const fold = g.kind === "limits" ? (g.folded ? "▸ " : "▾ ") : "  ";
  const name = style.bold(g.name) + (g.plan ? ` ${style.dim(g.plan)}` : "") + (g.active ? ` ${style.accent("● in use")}` : "");
  const status = g.failed ? style.hot(cut(g.status, Math.max(8, width - 30))) : g.dim ? style.warn(`${g.status} (stale)`) : style.dim(g.status);
  return spread(`${num}${fold}${name}`, status, width);
}

// The whole card. model: cardModel(); session: sessionView() or null; windows: the raw
// Window per "<providerId>:<windowId>", for the pace mark; extra: notice lines under the session.
export function renderCard({ model, session, sessionNote, windows = {}, width, now, busy = false }) {
  const w = Math.max(30, width);
  const lines = [];

  if (session) {
    const title = style.bold(`Session · ${session.title || "?"}`);
    lines.push(spread(title, session.who ? style.accent(session.who) : "", w));
    const c = session.context;
    const ctx = c.fill != null
      ? `  ${pad("Context", 10)}${bar(Math.max(0, Math.min(30, w - 30)), c.fill, null, c.level)} ${(LEVEL[c.level] ?? style.ok)(c.text)}  ${style.dim(c.detail ?? "")}`
      : `  ${pad("Context", 10)}${c.text} tokens`;
    lines.push(ctx);
    lines.push(`  ${style.dim([session.calls, session.compactions, session.last].filter(Boolean).join(" · "))}`);
    lines.push("");
  } else if (sessionNote) {
    lines.push(style.dim(sessionNote));
    lines.push("");
  }

  if (model.empty) {
    lines.push(style.dim(busy ? "Reading your limits…" : "No provider found: install claude, codex, agy, opencode or pi."));
  }

  model.groups.forEach((g, i) => {
    if (g.kind === "spend") {
      const nums = g.today != null ? `${g.today} / ${g.week}` : "—";
      lines.push(spread(`${style.dim(`${i + 1} `)}  ${style.bold(g.name)}  ${style.dim("tokens today / 7d")}`, g.failed ? style.hot(cut(g.status, 24)) : nums, w));
      if (g.age) lines.push(`    ${style.dim(g.age)}`);
      lines.push("");
      return;
    }
    lines.push(header(g, i, w));
    if (g.age) lines.push(`    ${style.dim(g.age)}`);
    const nameW = Math.min(22, Math.max(8, ...g.rows.map((r) => r.long.length)));
    const rows = g.folded ? (g.summary ? [g.summary] : []) : g.rows;
    for (const r of rows) lines.push(limitLine(r, w, nameW, windows[`${g.providerId}:${r.id}`], now));
    if (!g.folded && g.rows.length === 0 && !g.failed) lines.push(`  ${style.dim("no limits yet")}`);
    lines.push("");
  });

  return lines;
}

export const FOOTER = `${style.dim("r")} refresh  ${style.dim("1–9")} fold  ${style.dim("q")} close   ${style.dim("│ time passed  ▲ ahead of it")}`;
