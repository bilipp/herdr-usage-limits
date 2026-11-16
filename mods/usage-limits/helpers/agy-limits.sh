#!/bin/sh
# Prints Antigravity's (agy) last saved quota, as helpers/agy-statusline.sh saved it
# from agy's status line, and exits. Reads no tokens and starts nothing.
#
# Exit: 0 = printed (nothing when agy hasn't shown its status line yet), 127 = agy not
# installed. Override the binary with HERDR_USAGE_AGY_BIN, the file with HERDR_USAGE_AGY_CACHE.
f=${HERDR_USAGE_AGY_CACHE:-${XDG_CACHE_HOME:-$HOME/.cache}/herdr-usage-limits/antigravity.json}
command -v "${HERDR_USAGE_AGY_BIN:-agy}" >/dev/null 2>&1 || [ -x "$HOME/.local/bin/agy" ] || exit 127
[ -f "$f" ] && tr -d '\n' < "$f" && echo
exit 0
