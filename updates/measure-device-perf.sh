#!/usr/bin/env bash
set -euo pipefail

# NovaTV OS v1.1.0 — On-Device Performance & Memory Verification Script
# Run on the Raspberry Pi Zero 2 W after deploying the update package.

BASE_URL="${NOVATV_URL:-http://127.0.0.1:3000}"

echo "=== NovaTV OS Device Performance Report ==="
date -u +"Timestamp (UTC): %Y-%m-%dT%H:%M:%SZ"
echo "Host: $(uname -a)"
echo ""

echo "--- 1. Memory & ZRAM ---"
free -m
echo ""
if command -v swapon >/dev/null 2>&1; then
  swapon --show || true
fi
echo ""

echo "--- 2. Service & Chromium Process Memory ---"
for svc in novatv-backend.service novatv-kiosk.service; do
  if systemctl is-active --quiet "$svc" 2>/dev/null; then
    echo "[$svc] active"
  else
    echo "[$svc] INACTIVE"
  fi
done

ps -eo pid,ppid,rss:8,vsz:9,comm,args --sort=-rss | awk 'NR==1 || /python3|chromium|mpv|Xorg|openbox/' | head -n 12
echo ""

if pgrep -af chromium >/dev/null 2>&1; then
  if pgrep -af chromium | grep -q -- '--no-sandbox'; then
    echo "WARNING: --no-sandbox detected in Chromium arguments!"
  else
    echo "Security check: Chromium sandbox is ENABLED (--no-sandbox absent)."
  fi
fi
echo ""

echo "--- 3. Local API & Asset Latency (5-run average) ---"
python3 - << 'PY'
import json
import time
import urllib.request

base = "http://127.0.0.1:3000"
endpoints = ["/api/health", "/api/state", "/tv", "/tv/styles.css", "/tv/app.js"]

for ep in endpoints:
    samples = []
    size_bytes = 0
    for _ in range(5):
        t0 = time.perf_counter()
        with urllib.request.urlopen(base + ep, timeout=5) as resp:
            body = resp.read()
            size_bytes = len(body)
        samples.append((time.perf_counter() - t0) * 1000.0)
    avg_ms = sum(samples) / len(samples)
    max_ms = max(samples)
    print(f"  {ep:<18} avg={avg_ms:6.2f} ms  max={max_ms:6.2f} ms  size={size_bytes/1024:6.1f} KB")

with urllib.request.urlopen(base + "/api/state", timeout=5) as resp:
    st = json.loads(resp.read().decode("utf-8"))
    print(f"\n  OS Version:           {st.get('version')}")
    print(f"  Resolution:           {st.get('resolution')}")
    print(f"  Ultra Performance:    {st.get('ultraPerformanceMode')}")
    print(f"  Low Memory Mode:      {st.get('lowMemoryMode')}")
    print(f"  Wallpaper Asset:      {st.get('wallpaper')}")
PY

echo ""
echo "--- 4. Interactive Input-to-Paint Latency Verification (<100 ms target) ---"
echo "On your TV screen, open: System Settings -> Storage & Telemetry -> Run 20-Step D-Pad Benchmark."
echo "That executes 20 spatial D-pad moves and records real requestAnimationFrame input-to-paint ms."
echo "Or inspect window.__novatvPerf in Chromium DevTools."
