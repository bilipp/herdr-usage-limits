-- Usage limits for Rex: a key toggles a floating pane with your Claude Code, Codex and
-- Antigravity limits, OpenCode and Pi spend, and the focused agent's session.
--
-- Install: link this folder into Rex's config folder, then in ~/.config/rex/init.lua:
--   require("rex-usage-limits").setup{ key = "cmd+shift+u" }
--
-- Options (all optional):
--   key    = "cmd+shift+u"          -- the binding; false binds nothing (use the action)
--   node   = "node"                  -- node to run with, found on your interactive shell's PATH
--   bounds = { 0.55, 0.05, 0.43, 0.6 } -- the float, as x, y, w, h fractions of the window
local M = { options = {} }

local SHELL_FLAVOR = "com.superlogical.terminal.shell"
local DEFAULTS = { key = "cmd+shift+u", node = "node", bounds = { 0.55, 0.05, 0.43, 0.6 } }

local function plugin_dir()
  local source = (debug.getinfo(1, "S").source or ""):gsub("^@", "")
  local dir = source:match("^(/.*)/[^/]*$")
  if dir then return dir end
  local config = os.getenv("REX_CONFIG")
  local config_dir = config and config:match("^(.*)/[^/]*$")
    or (os.getenv("XDG_CONFIG_HOME") or (os.getenv("HOME") .. "/.config")) .. "/rex"
  local relative = source:match("^(.*)/[^/]*$")
  return relative and (config_dir .. "/" .. relative) or config_dir
end

-- The float this config opened last, so the key closes it instead of stacking another.
local open_layer = nil

local function close()
  if not open_layer then return false end
  local layer = open_layer
  open_layer = nil
  -- Fails when the pane already closed itself (q): then there's nothing to close.
  local _, err = rex.session.close_layer{ layer_id = layer }
  return err == nil
end

local function open(ctx)
  local command = { M.options.node, M.options.script }
  if ctx and ctx.block_id then
    command[#command + 1] = "--block"
    command[#command + 1] = ctx.block_id
  end
  local layer, err = rex.session.new_layer{
    bounds = M.options.bounds,
    focus  = true,
    layout = {
      block = {
        flavor  = SHELL_FLAVOR,
        label   = "usage limits",
        -- interactive: node from nvm and the agents' CLIs are often only on that PATH.
        options = { command = command, interactive = true },
      },
    },
  }
  if err ~= nil then error(tostring(err), 0) end
  open_layer = layer.layer_id
  return { layer_id = layer.layer_id }
end

function M.toggle(ctx)
  if close() then return { closed = true } end
  return open(ctx)
end

function M.setup(opts)
  opts = opts or {}
  for k, v in pairs(DEFAULTS) do M.options[k] = v end
  for k, v in pairs(opts) do M.options[k] = v end
  M.options.script = plugin_dir() .. "/usage-limits.js"

  rex.action{
    name        = "usage_limits",
    title       = "Usage Limits",
    description = "Show or hide your Claude Code, Codex and Antigravity limits, OpenCode and Pi spend, and the focused agent's session.",
    category    = "Usage",
    keywords    = "claude codex limits usage quota tokens",
    run = function(ctx) return M.toggle(ctx) end,
  }
  if M.options.key then rex.bind(M.options.key, "usage_limits") end
  return M
end

return M
