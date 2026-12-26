#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
SERVER_DIR="$ROOT_DIR/server"
WEB_DIR="$ROOT_DIR/client/web-dashboard"
APP_DIR="$ROOT_DIR/client/android-app"

HOST_IP="$(hostname -I 2>/dev/null | tr ' ' '\n' | awk '/^[0-9]+\.[0-9]+\.[0-9]+\.[0-9]+$/ && $1 !~ /^127\./ && $1 !~ /^172\.17\./ {print $1; exit}')"
HOST_IP="${HOST_IP:-127.0.0.1}"
SERVER_PORT="${PORT:-4000}"
WEB_PORT="${WEB_PORT:-3000}"
SERVER_URL="http://127.0.0.1:${SERVER_PORT}"

detect_adb_serial() {
  if command -v adb >/dev/null 2>&1; then
    adb devices 2>/dev/null | awk 'NR>1 && $2=="device" {print $1; exit}'
  fi
}

sync_android_env() {
  local env_file="$APP_DIR/.env"
  local speed_url=""
  if [ -f "$env_file" ]; then
    speed_url="$(grep -E '^EXPO_PUBLIC_SPEEDTEST_URL=' "$env_file" | head -n1 | cut -d= -f2- || true)"
  fi

  cat > "$env_file" <<EOF
EXPO_PUBLIC_API_URL=http://${HOST_IP}:${SERVER_PORT}
EXPO_PUBLIC_SOCKET_URL=http://${HOST_IP}:${SERVER_PORT}
EXPO_PUBLIC_DEBUG_MODE=true
EOF

  if [ -n "$speed_url" ]; then
    echo "EXPO_PUBLIC_SPEEDTEST_URL=${speed_url}" >> "$env_file"
  fi

  echo "[OK] Synced $env_file -> http://${HOST_IP}:${SERVER_PORT}"
}

ensure_sdk() {
  local sdk_dir="${ANDROID_HOME:-$HOME/Android/Sdk}"
  if [ -d "$sdk_dir" ]; then
    export ANDROID_HOME="$sdk_dir"
    export PATH="$ANDROID_HOME/platform-tools:$ANDROID_HOME/emulator:$PATH"
    if [ -d "$APP_DIR/android" ]; then
      echo "sdk.dir=$ANDROID_HOME" > "$APP_DIR/android/local.properties"
      echo "[OK] ANDROID_HOME=$ANDROID_HOME"
    fi
  else
    echo "[WARN] Android SDK not found at $sdk_dir. Set ANDROID_HOME manually."
  fi
}

cmd="${1:-help}"

case "$cmd" in
  ip)
    echo "Detected LAN IP: $HOST_IP"
    echo "Android .env URL: http://${HOST_IP}:${SERVER_PORT}"
    ;;

  server)
    echo "==> Starting Backend Server (PORT=${SERVER_PORT})"
    if command -v fuser >/dev/null 2>&1; then
      fuser -k "${SERVER_PORT}/tcp" >/dev/null 2>&1 || true
    fi
    cd "$SERVER_DIR"
    pnpm run dev
    ;;

  web)
    echo "==> Starting Web Dashboard (PORT=${WEB_PORT})"
    cd "$WEB_DIR"
    pnpm dev --port "$WEB_PORT"
    ;;

  smoke)
    echo "==> Running Backend + Socket.io Smoke Test against ${SERVER_URL}"
    curl -fsS "${SERVER_URL}/api/health"
    echo ""
    node "$APP_DIR/scripts/smoke-test.mjs"
    echo "==> Recent sessions:"
    curl -fsS "${SERVER_URL}/api/sessions"
    echo ""
    ;;

  adb)
    echo "==> Checking ADB devices..."
    adb devices -l
    serial="$(detect_adb_serial || true)"
    if [ -n "$serial" ]; then
      adb -s "$serial" reverse tcp:8081 tcp:8081
      echo "[OK] Forwarded tcp:8081 on device $serial"
    else
      echo "[WARN] No authorized Android device connected."
    fi
    ;;

  dev|android)
    sync_android_env
    if command -v fuser >/dev/null 2>&1; then
      fuser -k 8081/tcp >/dev/null 2>&1 || true
    fi
    serial="$(detect_adb_serial || true)"
    if [ -n "$serial" ]; then
      adb -s "$serial" reverse tcp:8081 tcp:8081
      echo "[OK] ADB reverse tcp:8081 active on $serial"
      cd "$APP_DIR"
      npx expo start --dev-client --localhost -c
    else
      echo "[WARN] No USB device found. Starting Dev Client over LAN (${HOST_IP}:8081)..."
      cd "$APP_DIR"
      npx expo start --dev-client --lan -c
    fi
    ;;

  build)
    sync_android_env
    ensure_sdk
    serial="$(detect_adb_serial || true)"
    if [ -n "$serial" ]; then
      adb -s "$serial" reverse tcp:8081 tcp:8081
    fi
    cd "$APP_DIR"
    npx expo run:android -d
    ;;

  tunnel-info)
    cat <<EOF
অন্য Wi-Fi বা SIM Data থেকে কাস্টমারকে সার্ভিস দিতে চাইলে লোকাল IP-র বদলে পাবলিক HTTPS URL লাগবে:
1. Cloudflare Tunnel (ফ্রি, টেস্টিংয়ের জন্য):
   cloudflared tunnel --url http://127.0.0.1:${SERVER_PORT}
2. প্রাপ্ত https://xxxx.trycloudflare.com URL-টি বসাও:
   - client/android-app/.env -> EXPO_PUBLIC_API_URL ও EXPO_PUBLIC_SOCKET_URL
   - client/web-dashboard/.env -> API/Socket URL
   - server/.env -> CLIENT_URL (Web Dashboard-এর অরিজিনসহ)
3. প্রোডাকশনে ব্যাকএন্ডটি ISP-র নিজস্ব পাবলিক/BDIX সার্ভারে HTTPS/WSS দিয়ে হোস্ট করো।
EOF
    ;;

  *)
    cat <<EOF
Usage: ./run-project.sh <command>

  ip          -> ল্যাপটপের বর্তমান LAN IP দেখাবে (${HOST_IP})
  server      -> Backend Server চালু করবে (PORT=${SERVER_PORT})
  web         -> Web Dashboard চালু করবে (PORT=${WEB_PORT})
  smoke       -> Backend Health + Socket Smoke Test চালাবে
  adb         -> কানেক্টেড Android ফোন চেক করে tcp:8081 রিভার্স করবে
  dev/android -> android-app/.env-এ বর্তমান IP বসিয়ে Dev Client Metro চালু করবে
  build       -> Android SDK যাচাই করে ফোনে Native Dev Build ইনস্টল করবে
  tunnel-info -> অন্য Wi-Fi থেকে কানেক্ট করার নির্দেশনা দেখাবে
EOF
    ;;
esac