#!/usr/bin/env bash
# Runs a command with the Node.js version from .nvmrc when nvm is installed.
# VS Code tasks don't load nvm, so they would otherwise use nvm's default Node.js.
nvm_script="${NVM_DIR:-$HOME/.nvm}/nvm.sh"
if [ -s "$nvm_script" ]; then
  . "$nvm_script"
  nvm use --silent "$(cat "$(dirname "$0")/../.nvmrc")" >/dev/null || exit 1
fi
exec "$@"
