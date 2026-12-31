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
  local api_override=""
  local socket_override=""
  if [ -f "$env_file" ]; then
    speed_url="$(grep -E '^EXPO_PUBLIC_SPEEDTEST_URL=' "$env_file" | head -n1 | cut -d= -f2- || true)"
    api_override="$(grep -E '^EXPO_PUBLIC_API_URL=https://' "$env_file" | head -n1 | cut -d= -f2- || true)"
    socket_override="$(grep -E '^EXPO_PUBLIC_SOCKET_URL=https://' "$env_file" | head -n1 | cut -d= -f2- || true)"
  fi

  local target_api="${api_override:-http://${HOST_IP}:${SERVER_PORT}}"
  local target_socket="${socket_override:-http://${HOST_IP}:${SERVER_PORT}}"

  cat > "$env_file" <<EOF
EXPO_PUBLIC_API_URL=${target_api}
EXPO_PUBLIC_SOCKET_URL=${target_socket}
EXPO_PUBLIC_DEBUG_MODE=true
EOF

  if [ -n "$speed_url" ]; then
    echo "EXPO_PUBLIC_SPEEDTEST_URL=${speed_url}" >> "$env_file"
  fi

  echo "[OK] Synced $env_file -> ${target_api}"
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
    echo "Android .env LAN URL: http://${HOST_IP}:${SERVER_PORT}"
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

  apk)
    sync_android_env
    ensure_sdk
    echo "==> Building Standalone Release APK (opens offline without Metro)..."
    cd "$APP_DIR/android"
    ./gradlew assembleRelease -x lint -x test
    APK_PATH="$APP_DIR/android/app/build/outputs/apk/release/app-release.apk"
    echo "[OK] APK ready: $APK_PATH"
    serial="$(detect_adb_serial || true)"
    if [ -n "$serial" ] && [ -f "$APK_PATH" ]; then
      echo "==> Installing APK to $serial..."
      adb -s "$serial" install -r "$APK_PATH"
      echo "[OK] Installed standalone APK on $serial (no Metro needed)"
    else
      echo "[WARN] Connect phone via USB and run: adb install -r \"$APK_PATH\""
    fi
    ;;

  tunnel-info)
    cat <<EOF
Wi-Fi-তে ইন্টারনেট না থাকা অবস্থায় SIM Data দিয়ে কাস্টমারকে সার্ভিস দিতে চাইলে:
1. Cloudflare Tunnel (টেস্টিংয়ের জন্য):
   cloudflared tunnel --url http://127.0.0.1:${SERVER_PORT}
2. প্রাপ্ত https://xxxx.trycloudflare.com URL-টি client/android-app/.env-এ বসাও:
   EXPO_PUBLIC_API_URL=https://xxxx.trycloudflare.com
   EXPO_PUBLIC_SOCKET_URL=https://xxxx.trycloudflare.com
   (একবার ./run-project.sh apk চালালে URL-টি অফলাইন APK-তে সেভ হয়ে যাবে।)
3. একই URL client/web-dashboard/.env এবং server/.env (CLIENT_URL)-এ বসাও।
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
  dev/android -> Dev Client Metro চালু করবে (HTTPS override থাকলে তা বজায় রাখবে)
  build       -> ফোনে Native Debug Dev Build ইনস্টল করবে
  apk         -> Metro ছাড়াই অফলাইনে চলে এমন Standalone Release APK তৈরি ও ইনস্টল করবে
  tunnel-info -> SIM Data থেকে সার্ভারে যুক্ত হওয়ার নির্দেশনা দেখাবে
EOF
    ;;
esac