#!/bin/bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
INSTALL_DIR="${HOME}/.pachat-dark"
PORT="${PACHAT_DARK_PORT:-18472}"
PLIST_DIR="${HOME}/Library/LaunchAgents"
PLIST_PATH="${PLIST_DIR}/ai.pachat.dark.proxy.plist"
PACHAT_APP="/Applications/Pachat.app"
DARK_APP="/Applications/Pachat Dark.app"
UID_NUM="$(id -u)"

if [ "$(uname -s)" != "Darwin" ]; then
  echo "Error: Pachat Dark installer currently supports macOS only."
  exit 1
fi

if [ ! -d "$PACHAT_APP" ]; then
  echo "Error: ${PACHAT_APP} not found. Please install Pachat Desktop first."
  exit 1
fi

# Locate Node.js (v18+ required)
NODE_BIN=""
for candidate in \
  "$(command -v node 2>/dev/null || true)" \
  "/opt/homebrew/bin/node" \
  "/usr/local/bin/node" \
  "${HOME}"/.nvm/versions/node/*/bin/node; do
  if [ -n "$candidate" ] && [ -x "$candidate" ]; then
    NODE_BIN="$candidate"
    break
  fi
done

if [ -z "$NODE_BIN" ]; then
  echo "Error: Node.js (>= 18) not found. Install via Homebrew (brew install node) or nvm."
  exit 1
fi

NODE_MAJOR="$("$NODE_BIN" -p 'process.versions.node.split(".")[0]')"
if [ "$NODE_MAJOR" -lt 18 ]; then
  echo "Error: Node.js 18+ is required (found v$("$NODE_BIN" -v))."
  exit 1
fi

echo "Installing Pachat Dark using ${NODE_BIN}..."

mkdir -p "$INSTALL_DIR" "$PLIST_DIR"
cp "${SCRIPT_DIR}/proxy.mjs" "${INSTALL_DIR}/proxy.mjs"
cp "${SCRIPT_DIR}/dark.css" "${INSTALL_DIR}/dark.css"
chmod +x "${INSTALL_DIR}/proxy.mjs"

# Generate user-specific launch.sh
cat > "${INSTALL_DIR}/launch.sh" <<EOF
#!/bin/bash
set -euo pipefail

PORT="\${PACHAT_DARK_PORT:-${PORT}}"
LOCAL_URL="http://127.0.0.1:\${PORT}"
PLIST="\${HOME}/Library/LaunchAgents/ai.pachat.dark.proxy.plist"
UID_NUM="\$(id -u)"

# 1. Ensure LaunchAgent proxy is running and healthy
if ! curl -sf --max-time 1 "\${LOCAL_URL}/__pachat_dark_health" >/dev/null 2>&1; then
  if [ -f "\$PLIST" ]; then
    launchctl bootstrap "gui/\${UID_NUM}" "\$PLIST" >/dev/null 2>&1 || true
    launchctl kickstart -k "gui/\${UID_NUM}/ai.pachat.dark.proxy" >/dev/null 2>&1 || true
  fi
  for _ in \$(seq 1 30); do
    if curl -sf --max-time 1 "\${LOCAL_URL}/__pachat_dark_health" >/dev/null 2>&1; then
      break
    fi
    sleep 0.1
  done
fi

# 2. If Pachat is already running with our dark proxy, bring it to front
if ps aux | grep -F "/Applications/Pachat.app" | grep -F "127.0.0.1%3A\${PORT}" | grep -v grep >/dev/null 2>&1; then
  open -a /Applications/Pachat.app
  exit 0
fi

# 3. Otherwise quit any existing Pachat instance cleanly
if pgrep -x Pachat >/dev/null 2>&1; then
  osascript -e 'tell application "Pachat" to quit' >/dev/null 2>&1 || true
  for _ in \$(seq 1 50); do
    if ! pgrep -x Pachat >/dev/null 2>&1; then
      break
    fi
    sleep 0.1
  done
fi

# 4. Launch Pachat pointing at local dark proxy + native macOS dark chrome
open --env "PACHAT_URL=\${LOCAL_URL}" -a /Applications/Pachat.app --args --force-dark-mode
EOF
chmod +x "${INSTALL_DIR}/launch.sh"

# Generate LaunchAgent plist
cat > "$PLIST_PATH" <<EOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key>
  <string>ai.pachat.dark.proxy</string>
  <key>ProgramArguments</key>
  <array>
    <string>${NODE_BIN}</string>
    <string>${INSTALL_DIR}/proxy.mjs</string>
  </array>
  <key>EnvironmentVariables</key>
  <dict>
    <key>PACHAT_DARK_PORT</key>
    <string>${PORT}</string>
  </dict>
  <key>RunAtLoad</key>
  <true/>
  <key>KeepAlive</key>
  <true/>
  <key>StandardOutPath</key>
  <string>${INSTALL_DIR}/proxy.log</string>
  <key>StandardErrorPath</key>
  <string>${INSTALL_DIR}/proxy.log</string>
</dict>
</plist>
EOF

# Build /Applications/Pachat Dark.app launcher bundle
mkdir -p "${DARK_APP}/Contents/MacOS" "${DARK_APP}/Contents/Resources"
cat > "${DARK_APP}/Contents/Info.plist" <<EOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>CFBundleDisplayName</key>
  <string>Pachat Dark</string>
  <key>CFBundleExecutable</key>
  <string>PachatDark</string>
  <key>CFBundleIconFile</key>
  <string>icon.icns</string>
  <key>CFBundleIdentifier</key>
  <string>ai.pachat.dark.launcher</string>
  <key>CFBundleInfoDictionaryVersion</key>
  <string>6.0</string>
  <key>CFBundleName</key>
  <string>Pachat Dark</string>
  <key>CFBundlePackageType</key>
  <string>APPL</string>
  <key>CFBundleShortVersionString</key>
  <string>1.0.0</string>
  <key>LSUIElement</key>
  <true/>
</dict>
</plist>
EOF

cat > "${DARK_APP}/Contents/MacOS/PachatDark" <<EOF
#!/bin/bash
exec "${INSTALL_DIR}/launch.sh"
EOF
chmod +x "${DARK_APP}/Contents/MacOS/PachatDark"

if [ -f "${PACHAT_APP}/Contents/Resources/icon.icns" ]; then
  cp "${PACHAT_APP}/Contents/Resources/icon.icns" "${DARK_APP}/Contents/Resources/icon.icns"
fi

# Start / reload LaunchAgent
launchctl bootout "gui/${UID_NUM}/ai.pachat.dark.proxy" >/dev/null 2>&1 || true
launchctl bootstrap "gui/${UID_NUM}" "$PLIST_PATH"

sleep 0.5
if curl -sf --max-time 2 "http://127.0.0.1:${PORT}/__pachat_dark_health" >/dev/null 2>&1; then
  echo "Proxy is healthy on http://127.0.0.1:${PORT}."
else
  echo "Warning: proxy health check did not respond yet. Check ${INSTALL_DIR}/proxy.log."
fi

echo ""
echo "Done! Installed:"
echo "  - Launcher: ${DARK_APP}"
echo "  - Theme CSS: ${INSTALL_DIR}/dark.css (edit & press Cmd+R in Pachat to reload)"
echo ""
echo "First-time login note: sign in once with Email OTP (Send code), not Google OAuth."
echo "Launching Pachat Dark..."
"${INSTALL_DIR}/launch.sh"
