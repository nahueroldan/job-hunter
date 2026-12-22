#!/bin/sh
set -eu
label=com.job-hunter.worker
launchctl bootout "gui/$(id -u)/$label" 2>/dev/null || true
rm -f "$HOME/Library/LaunchAgents/$label.plist"
echo "Desinstalado."
