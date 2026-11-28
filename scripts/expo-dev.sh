#!/bin/bash
# LIFT Expo dev server on macOS, reachable from Expo Go over BOTH the home LAN and Tailscale.
#
#   scripts/expo-dev.sh install    install + start the always-on launchd agent (starts at login, restarts on crash)
#   scripts/expo-dev.sh status     health-check the server on the LAN and Tailscale addresses, print the exp:// URLs
#   scripts/expo-dev.sh restart    restart the agent (e.g. after a dependency change)
#   scripts/expo-dev.sh stop       stop the agent until the next `start` or login
#   scripts/expo-dev.sh start      start a stopped agent
#   scripts/expo-dev.sh uninstall  remove the agent
#   scripts/expo-dev.sh logs       follow the server log
#   scripts/expo-dev.sh run        run the server in the foreground (what the agent executes)
#
# How "both addresses" works: Expo listens on every interface, and when
# REACT_NATIVE_PACKAGER_HOSTNAME is NOT set it builds the bundle URL from the address the
# phone connected on. So one server serves exp://<lan-ip>:8081 and exp://<tailscale-ip>:8081.
# Never set that variable: it pins one address and the phone on the other network gets
# a bundle URL it cannot reach. The addresses are detected at run time; none are stored
# in this (public) repo. Bash 3.2 compatible (launchd runs /bin/bash).
set -uo pipefail

PORT="${LIFT_EXPO_PORT:-8081}"
LABEL="app.lift.expo"
PLIST="$HOME/Library/LaunchAgents/$LABEL.plist"
LOG="$HOME/Library/Logs/lift-expo.log"
APP_DIR="$(cd "$(dirname "$0")/.." && pwd)"
DOMAIN="gui/$(id -u)"

lan_ip() {
  local ifc
  ifc="$(route -n get default 2>/dev/null | awk '/interface:/{print $2}')"
  [ -n "$ifc" ] && ipconfig getifaddr "$ifc" 2>/dev/null
}

tailscale_bin() {
  if command -v tailscale >/dev/null 2>&1; then command -v tailscale
  elif [ -x /Applications/Tailscale.app/Contents/MacOS/Tailscale ]; then echo /Applications/Tailscale.app/Contents/MacOS/Tailscale
  fi
}

tailscale_ip() {
  local ts; ts="$(tailscale_bin)"
  [ -n "$ts" ] && "$ts" ip -4 2>/dev/null | head -1
}

# Ask the server for the manifest the way Expo Go does, via the given address, and
# check that the bundle URL it hands back points at that same address.
check_addr() { # $1 = label, $2 = ip
  local label="$1" ip="$2" status url
  if [ -z "$ip" ]; then echo "  ✗ $label: no address (network down / Tailscale off?)"; return 1; fi
  status="$(curl -s --max-time 5 "http://$ip:$PORT/status" 2>/dev/null)"
  if [ "$status" != "packager-status:running" ]; then echo "  ✗ $label: exp://$ip:$PORT — server not reachable"; return 1; fi
  url="$(curl -s --max-time 10 -H 'expo-platform: ios' -H 'accept: application/expo+json,application/json' \
        "http://$ip:$PORT/" | sed -n 's/.*"launchAsset":{[^}]*"url":"\([^"]*\)".*/\1/p')"
  case "$url" in
    "http://$ip:$PORT/"*) echo "  ✓ $label: exp://$ip:$PORT" ;;
    "") echo "  ✗ $label: exp://$ip:$PORT — no manifest (Expo CLI signed in? \`npx expo login\`)"; return 1 ;;
    *)  echo "  ✗ $label: exp://$ip:$PORT — bundle URL points elsewhere ($url); is REACT_NATIVE_PACKAGER_HOSTNAME set?"; return 1 ;;
  esac
}

cmd_status() {
  local rc=0 ts
  if launchctl print "$DOMAIN/$LABEL" >/dev/null 2>&1; then echo "agent: installed ($LABEL)"; else echo "agent: not installed (run: $0 install)"; fi
  echo "Expo Go URLs:"
  check_addr "Home Wi-Fi" "$(lan_ip)" || rc=1
  ts="$(tailscale_bin)"
  if [ -z "$ts" ]; then echo "  ✗ Tailscale: not installed"; rc=1
  else check_addr "Tailscale " "$(tailscale_ip)" || rc=1; fi
  return $rc
}

cmd_run() {
  unset REACT_NATIVE_PACKAGER_HOSTNAME
  export EXPO_NO_TELEMETRY=1 CI=1   # CI=1: no interactive prompts under launchd
  cd "$APP_DIR" || exit 1
  exec npx expo start --lan --port "$PORT"
}

cmd_install() {
  local npx_dir
  npx_dir="$(dirname "$(command -v npx)")" || { echo "npx not found"; exit 1; }
  # Another server already on the port (e.g. a manual one) would make the agent crash-loop.
  if lsof -tiTCP:"$PORT" -sTCP:LISTEN >/dev/null 2>&1 && ! launchctl print "$DOMAIN/$LABEL" >/dev/null 2>&1; then
    echo "Port $PORT is in use by another process (PID $(lsof -tiTCP:"$PORT" -sTCP:LISTEN | head -1)). Stop it first."; exit 1
  fi
  mkdir -p "$(dirname "$PLIST")" "$(dirname "$LOG")"
  cat > "$PLIST" <<EOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>$LABEL</string>
  <key>ProgramArguments</key>
  <array><string>/bin/bash</string><string>$APP_DIR/scripts/expo-dev.sh</string><string>run</string></array>
  <key>WorkingDirectory</key><string>$APP_DIR</string>
  <key>EnvironmentVariables</key>
  <dict><key>PATH</key><string>$npx_dir:/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin</string></dict>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><true/>
  <key>ThrottleInterval</key><integer>10</integer>
  <key>StandardOutPath</key><string>$LOG</string>
  <key>StandardErrorPath</key><string>$LOG</string>
</dict>
</plist>
EOF
  launchctl bootout "$DOMAIN/$LABEL" 2>/dev/null
  launchctl bootstrap "$DOMAIN" "$PLIST" || exit 1
  echo "Installed $PLIST; waiting for Expo..."
  wait_ready
  cmd_status
}

wait_ready() {
  local i
  for i in $(seq 1 60); do
    curl -s --max-time 2 "http://127.0.0.1:$PORT/status" | grep -q running && return 0
    sleep 2
  done
  echo "Expo did not come up within 2 minutes; see: $0 logs"; return 1
}

case "${1:-status}" in
  run)       cmd_run ;;
  install)   cmd_install ;;
  status)    cmd_status ;;
  restart)   launchctl kickstart -k "$DOMAIN/$LABEL" && sleep 3 && wait_ready && cmd_status ;;
  start)     launchctl bootstrap "$DOMAIN" "$PLIST" 2>/dev/null || launchctl kickstart "$DOMAIN/$LABEL"; wait_ready && cmd_status ;;
  stop)      launchctl bootout "$DOMAIN/$LABEL" && echo "stopped (starts again at next login, or: $0 start)" ;;
  uninstall) launchctl bootout "$DOMAIN/$LABEL" 2>/dev/null; rm -f "$PLIST"; echo "removed $LABEL" ;;
  logs)      tail -n 50 -f "$LOG" ;;
  *)         sed -n '2,12p' "$0"; exit 2 ;;
esac
