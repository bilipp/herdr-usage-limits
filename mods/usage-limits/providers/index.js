import claude, { claudeAccount } from "./claude.js";
import codex from "./codex.js";
import opencode from "./opencode.js";
import pi from "./pi.js";
import agy from "./agy.js";

const DEFAULT = [claude, codex, agy, opencode, pi];

// Order here is the order in the status bar and the settings popup.
// A live binding: configureProviders() swaps it, and every importer sees the new list.
export let PROVIDERS = DEFAULT;

// The block's props may list several Claude accounts, each with its own config dir:
//   "props": { "claudeAccounts": [
//     { "configDir": "~/.claude" },
//     { "configDir": "~/.claude-work", "name": "Claude Work" } ] }
// Each becomes a Claude provider of its own, in that order, in place of the single one.
// "id" and "name" are optional. The first account keeps the id "claude" (and so the
// choices already saved for it); the others get "claude-<folder suffix>", e.g. claude-work.
// No list, or nothing usable in it: the single Claude provider, from Herdr's environment.
export function claudeAccounts(list) {
  if (!Array.isArray(list)) return [];
  const out = [];
  for (const a of list) {
    const configDir = typeof a?.configDir === "string" ? a.configDir.trim() : "";
    if (!configDir || configDir.startsWith("-")) continue; // a path, never an option for the helper
    const suffix = configDir.replace(/\/+$/, "").split("/").pop().replace(/^\.?claude-?/, "").replace(/[^A-Za-z0-9]+/g, "-").toLowerCase();
    const id = typeof a.id === "string" && /^[a-z0-9-]+$/.test(a.id)
      ? a.id
      : out.length === 0 ? "claude" : `claude-${suffix || out.length + 1}`;
    if (out.some((x) => x.id === id)) continue;
    const name = typeof a.name === "string" && a.name.trim()
      ? a.name.trim()
      : id === "claude" ? "Claude" : `Claude ${suffix ? suffix[0].toUpperCase() + suffix.slice(1) : out.length + 1}`;
    out.push({ id, name, configDir });
  }
  return out;
}

export function providersFor(props) {
  const accounts = claudeAccounts(props?.claudeAccounts);
  if (accounts.length === 0) return DEFAULT;
  return [...accounts.map(claudeAccount), ...DEFAULT.filter((p) => p !== claude)];
}

export function configureProviders(props) {
  PROVIDERS = providersFor(props);
  return PROVIDERS;
}

// The config dirs session.sh should look in for a Claude session: none means its default.
export const claudeConfigDirs = (providers = PROVIDERS) => providers.filter((p) => p.configDir).map((p) => p.configDir);

// The Claude provider at a place (from 1) in claudeConfigDirs(), as session.sh names it. Else null.
export const claudeAccountAt = (n, providers = PROVIDERS) => providers.filter((p) => p.configDir)[n - 1] ?? null;
