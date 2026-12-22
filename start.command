#!/usr/bin/env bash
# Double-click to start Foxiper. If the Mac won't open it, run once in Terminal: chmod +x start.command
cd "$(dirname "$0")"
command -v node >/dev/null || { echo "Node.js is needed first: https://nodejs.org (LTS)"; read -n 1 -p "Press any key"; exit 1; }
[ -d node_modules/electron/dist ] || { echo "First run: installing (a minute or two)..."; npm install || { read -n 1 -p "Install failed. Press any key"; exit 1; }; }
nohup npm start >/dev/null 2>&1 &
echo "Foxiper is on your desktop. You can close this window."
