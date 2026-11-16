#!/bin/sh
# Antigravity (agy) status line hook: saves Gemini's quota for the usage-limits mod.
#
# agy gives its quota only to its status line command (settings.json statusLine), on
# stdin. This keeps just that (`quota`, `plan_tier`, the time), never the conversation,
# in ~/.cache/herdr-usage-limits/antigravity.json, and prints nothing, so agy's own
# line stays as it is (stack_with_default). Needs jq; without it, does nothing.
#
# Several agy may run at once, some with numbers seen a while ago: each bucket keeps
# the newest reading, the later reset and, for the same reset, the most used.
# HERDR_USAGE_AGY_CACHE overrides the file (tests).
command -v jq >/dev/null 2>&1 || exit 0
f=${HERDR_USAGE_AGY_CACHE:-${XDG_CACHE_HOME:-$HOME/.cache}/herdr-usage-limits/antigravity.json}
umask 077
mkdir -p "$(dirname "$f")" || exit 0
saved=$(jq -c . "$f" 2>/dev/null); [ -n "$saved" ] || saved={}
jq -ce --argjson saved "$saved" '
  def newest($old):
    if $old == null or (.reset_time // "") > ($old.reset_time // "") then .
    elif (.reset_time // "") < ($old.reset_time // "") then $old
    elif ($old.remaining_fraction // 1) < (.remaining_fraction // 1) then .remaining_fraction = $old.remaining_fraction
    else . end;
  select(.quota != null and (.quota | type) == "object")
  | {at: (now | floor), plan: (.plan_tier // $saved.plan // null),
     quota: (.quota | with_entries(.key as $k | .value |= newest($saved.quota[$k])))}' \
  > "$f.tmp.$$" 2>/dev/null && mv "$f.tmp.$$" "$f" || rm -f "$f.tmp.$$"
exit 0
