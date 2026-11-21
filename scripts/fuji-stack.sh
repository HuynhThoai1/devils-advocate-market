#!/usr/bin/env bash
# Chay 5 dich vu + dashboard o che do LIVE tren Avalanche Fuji, cau hinh giong scripts/run-live-fuji-e2e.ts.
# Script nay CHI KHOI DONG dich vu. KHONG gui giao dich nao cho den khi ban bam "Run Full Demo" (Mode: Live) tren dashboard.
#   bash scripts/fuji-stack.sh start     # bat
#   bash scripts/fuji-stack.sh stop      # tat
set -euo pipefail
R="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
L=/tmp/fuji-stack
mkdir -p "$L"

stop() {
  for f in dashboard buyer-agent critic-b critic-a verifier paid-apis; do
    [ -f "$L/$f.pid" ] && kill -- -"$(cat "$L/$f.pid")" 2>/dev/null || true
    rm -f "$L/$f.pid"
  done
  echo "da tat"
}

if [ "${1:-}" = "stop" ]; then stop; exit 0; fi
[ "${1:-}" = "start" ] || { echo "dung: bash $0 start|stop"; exit 1; }

# Phai tat cum hardhat cuc bo truoc (trung cong 4001-4005) va khong de RPC tro ve local.
unset RPC_URL LOCAL_RPC_URL
if ss -ltn | grep -qE ":(4001|4002|4003|4004|4005|5173)\b"; then echo "Cac cong 4001-4005/5173 dang bi dung. Tat cum cu truoc."; exit 1; fi

cd "$R"
TSX="$R/node_modules/.bin/tsx"
start() { # ten, file, bien moi truong...
  local name=$1 file=$2; shift 2
  (env "$@" setsid nohup "$TSX" "$file" > "$L/$name.log" 2>&1 & echo $! > "$L/$name.pid")
}
V=http://localhost:4001
start paid-apis   services/paid-apis/src/index.ts    DEMO_MODE=live PAID_APIS_PORT=4001 PAID_APIS_URL=$V
start verifier    services/verifier/src/index.ts     VERIFIER_PORT=4004 VENDOR_URL=$V
start critic-a    services/critics/src/index.ts      CRITIC_MODE=A CRITIC_A_PORT=4002 X402_ENABLED=true VENDOR_URL=$V VERIFIER_URL=http://localhost:4004
start critic-b    services/critics/src/index.ts      CRITIC_MODE=B CRITIC_B_PORT=4003 X402_ENABLED=true VENDOR_URL=$V VERIFIER_URL=http://localhost:4004
start buyer-agent services/buyer-agent/src/index.ts  DEMO_MODE=live BUYER_AGENT_PORT=4005 PAID_APIS_URL=$V CRITIC_A_URL=http://localhost:4002 CRITIC_B_URL=http://localhost:4003 VERIFIER_URL=http://localhost:4004
(setsid nohup npm --workspace=apps/dashboard run dev > "$L/dashboard.log" 2>&1 & echo $! > "$L/dashboard.pid")

for p in 4001 4002 4003 4004 4005; do
  ok=0; for i in $(seq 1 80); do curl -sf "http://localhost:$p/health" >/dev/null && { ok=1; break; } || sleep 0.5; done
  [ $ok = 1 ] && echo "cong $p: $(curl -s http://localhost:$p/health | cut -c1-150)" || { echo "cong $p KHONG len, xem $L/*.log"; stop; exit 1; }
done
echo
echo "Dashboard: http://localhost:5173  -> chon 'Mode: Live (Avalanche Fuji)' roi bam 'Run Full Demo'. Log: $L/*.log"
