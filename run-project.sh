#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
SERVER_DIR="$ROOT_DIR/server"
WEB_DIR="$ROOT_DIR/client/web-dashboard"
APP_DIR="$ROOT_DIR/client/android-app"

HOST_IP="$(hostname -I 2>/dev/null | awk '{for(i=1;i<=NF;i++) if ($i ~ /^[0-9]+\.[0-9]+\.[0-9]+\.[0-9]+$/ && $i !~ /^127\./ && $i !~ /^172\.17\./) {print $i; exit}}')"
HOST_IP="${HOST_IP:-127.0.0.1}"
SERVER_PORT="${PORT:-4000}"
SERVER_URL="http://127.0.0.1:${SERVER_PORT}"

cmd="${1:-help}"

check_health() {
  curl -fsS "${SERVER_URL}/api/health"
  echo ""
}

case "$cmd" in
  ip)
    echo "Detected LAN IP: $HOST_IP"
    echo "Use this in android-app/.env -> EXPO_PUBLIC_API_URL=http://${HOST_IP}:${SERVER_PORT}"
    ;;

  server)
    echo "==> Starting Backend Server ($SERVER_DIR)"
    cd "$SERVER_DIR"
    pnpm run dev
    ;;

  smoke)
    echo "==> Running Backend + Socket.io Smoke Test against ${SERVER_URL}"
    check_health
    node "$APP_DIR/scripts/smoke-test.mjs"
    echo "==> Recent sessions from DB:"
    curl -fsS "${SERVER_URL}/api/sessions"
    echo ""
    ;;

  adb)
    echo "==> Checking connected Android devices..."
    adb devices -l
    ;;

  android)
    echo "==> Preparing Android app (.env IP sync + Expo start)"
    if [ -f "$APP_DIR/.env" ]; then
      if grep -q '^EXPO_PUBLIC_API_URL=' "$APP_DIR/.env"; then
        sed -i "s|^EXPO_PUBLIC_API_URL=.*|EXPO_PUBLIC_API_URL=http://${HOST_IP}:${SERVER_PORT}|" "$APP_DIR/.env"
      else
        echo "EXPO_PUBLIC_API_URL=http://${HOST_IP}:${SERVER_PORT}" >> "$APP_DIR/.env"
      fi
      if grep -q '^EXPO_PUBLIC_SOCKET_URL=' "$APP_DIR/.env"; then
        sed -i "s|^EXPO_PUBLIC_SOCKET_URL=.*|EXPO_PUBLIC_SOCKET_URL=http://${HOST_IP}:${SERVER_PORT}|" "$APP_DIR/.env"
      else
        echo "EXPO_PUBLIC_SOCKET_URL=http://${HOST_IP}:${SERVER_PORT}" >> "$APP_DIR/.env"
      fi
      echo "[OK] Synced android-app/.env to http://${HOST_IP}:${SERVER_PORT}"
    fi
    cd "$APP_DIR"
    if [ ! -d "node_modules" ]; then
      pnpm install
    fi
    npx expo start --lan -c
    ;;

  *)
    cat <<EOF
Usage: ./run-project.sh <command>

  ip       -> PC-এর LAN IP দেখাবে (এখনকার IP: ${HOST_IP})
  server   -> Backend Server চালু করবে (Terminal 1)
  smoke    -> Health check + Socket.io smoke test + DB session list (Terminal 2)
  adb      -> USB/ADB দিয়ে ফোন কানেক্ট আছে কি না চেক করবে
  android  -> android-app/.env-এ IP বসিয়ে Expo চালু করবে (Terminal 3)
EOF
    ;;
esac