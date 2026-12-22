#!/bin/sh
# Instala el LaunchAgent que corre una pasada del worker al iniciar sesión y cada 15 minutos.
set -eu
repo=$(cd "$(dirname "$0")/.." && pwd)
label=com.job-hunter.worker
plist="$HOME/Library/LaunchAgents/$label.plist"
logs="$HOME/Library/Logs/job-hunter"
chrome="${CHROME_PATH:-/Applications/Google Chrome.app/Contents/MacOS/Google Chrome}"

node=$(command -v node) || { echo "No encuentro node." >&2; exit 1; }
claude=$(command -v claude) || { echo "No encuentro claude (Claude Code)." >&2; exit 1; }
[ -x "$chrome" ] || { echo "No encuentro Google Chrome." >&2; exit 1; }

xml() { printf '%s' "$1" | sed 's/&/\&amp;/g; s/</\&lt;/g; s/>/\&gt;/g'; }

mkdir -p "$(dirname "$plist")" "$logs"
cat > "$plist" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>$label</string>
  <key>ProgramArguments</key>
  <array>
    <string>$(xml "$node")</string>
    <string>--env-file-if-exists=.env</string>
    <string>cli/worker.js</string>
  </array>
  <key>WorkingDirectory</key><string>$(xml "$repo")</string>
  <key>EnvironmentVariables</key>
  <dict>
    <key>PATH</key><string>$(xml "$(dirname "$node"):$(dirname "$claude"):/usr/bin:/bin:/usr/sbin:/sbin")</string>
    <key>CHROME_PATH</key><string>$(xml "$chrome")</string>
  </dict>
  <key>RunAtLoad</key><true/>
  <key>StartInterval</key><integer>900</integer>
  <key>StandardOutPath</key><string>$(xml "$logs/worker.log")</string>
  <key>StandardErrorPath</key><string>$(xml "$logs/worker.log")</string>
</dict>
</plist>
PLIST

launchctl bootout "gui/$(id -u)/$label" 2>/dev/null || true
# bootout puede tardar en terminar y hacer fallar el primer bootstrap.
tries=1
until launchctl bootstrap "gui/$(id -u)" "$plist"; do
  [ "$tries" -lt 5 ] || { echo "No se pudo cargar el LaunchAgent." >&2; exit 1; }
  tries=$((tries + 1))
  sleep 1
done
echo "Instalado. Log: $logs/worker.log"
