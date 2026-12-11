#!/bin/bash
set -euo pipefail

UID_NUM="$(id -u)"

echo "Uninstalling Pachat Dark..."

launchctl bootout "gui/${UID_NUM}/ai.pachat.dark.proxy" >/dev/null 2>&1 || true
rm -f "${HOME}/Library/LaunchAgents/ai.pachat.dark.proxy.plist"
rm -rf "/Applications/Pachat Dark.app"
rm -rf "${HOME}/.pachat-dark"

echo "Done! Original /Applications/Pachat.app was never modified."
