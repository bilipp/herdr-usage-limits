# Usage limits for Rex

The same limits as the Herdr mod, for [Rex](https://www.superlogical.com/rex/docs/installation).
Rex has no status bar a plugin can draw in, so the hover card becomes a floating pane that a
key toggles. It uses the mod's own providers, helpers and view model, so the numbers and the
way they're read are the same.

```
Session · my-project                                    Claude Work
  Context   ━━━━━━━━━━━━━━━━━━━━─────────── 62%  124k of 200k
  12 calls · 1 compaction

1 ▾ Claude Max                                    updated 2 min ago
  5-hour         ━━━━━━━━━━━━━━━━━━━━━━━━━━│━━━  92%▲     38m       14:30
  Weekly         ━━━━━━━━━━━━━───│────────────  41%   4d 3h   Sat 17:00
2 ▾ Codex Plus                                    updated 2 min ago
  5-hour         ━━━━━━━━━━━━━━━━━━━━━━━──│────  71%  2h 10m       16:00
3   OpenCode  tokens today / 7d                          12k / 340k

r refresh  1–9 fold  q close   │ time passed  ▲ ahead of it
```

## Install

Needs Node 18 or later.

```sh
ln -s "$PWD/rex" ~/.config/rex/rex-usage-limits
```

Then add this to `~/.config/rex/init.lua` and run `rex config reload`:

```lua
require("rex-usage-limits").setup{ key = "cmd+shift+u" }
```

Press the key to open the pane, and press it again (or `q`, or Esc) to close it. You can also
open it from the command palette as **Usage Limits**.

| Option | Default | What it does |
| --- | --- | --- |
| `key` | `"cmd+shift+u"` | The binding. `false` binds nothing. |
| `node` | `"node"` | The Node to run, found on your interactive shell's PATH (nvm works). |
| `bounds` | `{ 0.55, 0.05, 0.43, 0.6 }` | Where the float sits: x, y, width and height, as fractions of the window. |

## Settings

`~/.config/rex/usage-limits.json` is optional. It takes the mod's `claudeAccounts` and its
preferences:

```json
{
  "claudeAccounts": [{ "configDir": "~/.claude" }, { "configDir": "~/.claude-work", "name": "Claude Work" }],
  "prefs": { "panelHidden": ["pi"], "folded": ["codex"] }
}
```

A fold made with a number key is saved in `~/.cache/rex-usage-limits/prefs.json` and wins
over `prefs` from then on.

## How it differs from the mod

- **No bar.** Rex can't show anything outside its panes, so everything is in the float.
- **Readings are cached** in `~/.cache/rex-usage-limits/state.json`. Opening the pane shows the
  last numbers at once, and the CLIs run on the same schedule as in the mod: every 5 minutes
  while the pane is open, and the first time you open it after that. `r` refreshes now, at
  most once every 30 seconds.
- **The session block** shows the agent in the pane that had focus when you opened the float.
  Rex reports which agent runs there and its process.
- **Codex with a shared daemon:** the pane says it can't tell which conversation is yours, and
  doesn't offer the mod's picker.
- **Reset times** show next to each countdown: the time today, the weekday within a week,
  the date beyond. A narrow pane drops them first.
- **Hover hints** are replaced by the `▲` mark. It means you're using that limit up faster than
  its time is passing.
