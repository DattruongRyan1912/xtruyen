#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"

EVIDENCE_DIR="${WAVE1_EVIDENCE_DIR:-/Users/ryantruong/Project/novellathai-evidence/wave-1}"
STATE_FILE="${WAVE1_STATE_FILE:-$EVIDENCE_DIR/runtime-state.json}"
LOG_DIR="$EVIDENCE_DIR/logs"
BIN_DIR="$EVIDENCE_DIR/bin"
CERT_DIR="$EVIDENCE_DIR/certs"
COMPOSE_FILE="$REPO_ROOT/deploy/compose.e2e.yaml"
COMPOSE_PROJECT="${WAVE1_COMPOSE_PROJECT:-novellathai-wave1-e2e}"

PG_PORT="${WAVE1_PG_PORT:-15433}"
REDIS_PORT="${WAVE1_REDIS_PORT:-6381}"
API_PORT="${WAVE1_API_PORT:-18080}"
WEB_PORT="${WAVE1_WEB_PORT:-6300}"
ADMIN_PORT="${WAVE1_ADMIN_PORT:-6301}"
HTTPS_PORT="${WAVE1_HTTPS_PORT:-18443}"

MODE="${WAVE1_MODE:-full}"
HTTPS_ENABLED="${WAVE1_HTTPS_PROFILE:-0}"
E2E_PG_PASSWORD="${E2E_POSTGRES_PASSWORD:-xtruyen_e2e}"
FIXTURE_PASSWORD="${WAVE1_FIXTURE_PASSWORD:-wave1-e2e-fixture-pass}"

usage() {
  cat <<EOF
Usage: bash scripts/wave1-runtime.sh <up|verify|down> [--mode full|api] [--https]
EOF
}

if [[ $# -lt 1 ]]; then
  usage >&2
  exit 2
fi

ACTION="$1"
shift

while [[ $# -gt 0 ]]; do
  case "$1" in
    --mode)
      MODE="${2:?--mode requires full or api}"
      shift 2
      ;;
    --https)
      HTTPS_ENABLED=1
      shift
      ;;
    -h|--help)
      usage
      exit 0
      ;;
    *)
      echo "Unknown option: $1" >&2
      usage >&2
      exit 2
      ;;
  esac
done

if [[ "$MODE" != "full" && "$MODE" != "api" ]]; then
  echo "Invalid mode: $MODE (expected full or api)" >&2
  exit 2
fi

port_listener_info() {
  local port="$1"
  lsof -nP -iTCP:"$port" -sTCP:LISTEN 2>/dev/null || true
}

require_ports_free() {
  local occupied=0
  local ports=("$PG_PORT" "$REDIS_PORT" "$API_PORT")
  if [[ "$MODE" == "full" ]]; then
    ports+=("$WEB_PORT" "$ADMIN_PORT")
  fi
  if [[ "$HTTPS_ENABLED" == "1" ]]; then
    ports+=("$HTTPS_PORT")
  fi
  for port in "${ports[@]}"; do
    local info
    info="$(port_listener_info "$port")"
    if [[ -n "$info" ]]; then
      echo "REFUSING STARTUP: target port $port is already occupied by an existing process (will not kill unrelated processes):" >&2
      echo "$info" >&2
      occupied=1
    fi
  done
  if [[ "$occupied" -ne 0 ]]; then
    exit 1
  fi
}

wait_http_ok() {
  local url="$1"
  local label="$2"
  local attempts="${3:-60}"
  for _ in $(seq 1 "$attempts"); do
    if curl --noproxy '*' --silent --fail --output /dev/null "$url" 2>/dev/null; then
      return 0
    fi
    sleep 0.5
  done
  echo "Timed out waiting for $label at $url" >&2
  return 1
}

start_https_proxy() {
  local run_token="${1:-}"
  mkdir -p "$CERT_DIR"
  local key_file="$CERT_DIR/novellathai.test.key"
  local crt_file="$CERT_DIR/novellathai.test.crt"
  if [[ ! -f "$key_file" || ! -f "$crt_file" ]]; then
    openssl req -x509 -newkey rsa:2048 -sha256 -days 7 -nodes \
      -keyout "$key_file" \
      -out "$crt_file" \
      -subj "/CN=novellathai.test" \
      -addext "subjectAltName=DNS:novellathai.test,DNS:admin.novellathai.test" >/dev/null 2>&1
  fi

  WAVE1_RUN_TOKEN="$run_token" \
  TLS_KEY="$key_file" \
  TLS_CERT="$crt_file" \
  WAVE1_API_PORT="$API_PORT" \
  WAVE1_WEB_PORT="$WEB_PORT" \
  WAVE1_ADMIN_PORT="$ADMIN_PORT" \
  WAVE1_HTTPS_PORT="$HTTPS_PORT" \
  WAVE1_MODE="$MODE" \
  node -e '
const fs = require("node:fs");
const http = require("node:http");
const https = require("node:https");

const apiPort = Number(process.env.WAVE1_API_PORT);
const webPort = Number(process.env.WAVE1_WEB_PORT);
const adminPort = Number(process.env.WAVE1_ADMIN_PORT);
const httpsPort = Number(process.env.WAVE1_HTTPS_PORT);
const mode = process.env.WAVE1_MODE;

const options = {
  key: fs.readFileSync(process.env.TLS_KEY),
  cert: fs.readFileSync(process.env.TLS_CERT),
};

const server = https.createServer(options, (req, res) => {
  const rawHost = (req.headers.host || "").split(":")[0].toLowerCase();
  const urlPath = req.url || "/";
  const isApi = urlPath.startsWith("/v1") || urlPath === "/healthz" || urlPath === "/readyz";
  let targetPort = apiPort;
  if (!isApi) {
    if (mode !== "full") {
      res.writeHead(503, { "content-type": "application/json" });
      res.end(JSON.stringify({ error: "frontend disabled in api mode" }));
      return;
    }
    targetPort = rawHost.startsWith("admin.") ? adminPort : webPort;
  }

  const headers = { ...req.headers };
  delete headers["forwarded"];
  delete headers["x-forwarded-for"];
  delete headers["x-forwarded-proto"];
  delete headers["x-forwarded-host"];
  delete headers["x-forwarded-port"];
  headers["x-forwarded-for"] = req.socket.remoteAddress || "127.0.0.1";
  headers["x-forwarded-proto"] = "https";
  headers["x-forwarded-host"] = req.headers.host || rawHost;

  const proxyReq = http.request(
    {
      hostname: "127.0.0.1",
      port: targetPort,
      path: urlPath,
      method: req.method,
      headers,
    },
    (proxyRes) => {
      res.writeHead(proxyRes.statusCode || 502, proxyRes.headers);
      proxyRes.pipe(res);
    }
  );
  proxyReq.on("error", (err) => {
    res.writeHead(502, { "content-type": "application/json" });
    res.end(JSON.stringify({ error: err.message }));
  });
  req.pipe(proxyReq);
});

server.listen(httpsPort, "127.0.0.1", () => {
  console.log(`wave1 https proxy listening on 127.0.0.1:${httpsPort}`);
});
' \
    >"$LOG_DIR/https-proxy.log" 2>&1 &
  echo $!
}

write_state() {
  local pids_json="$1"
  node -e '
const fs = require("node:fs");
const state = {
  runId: process.env.RUN_ID,
  startedAt: new Date().toISOString(),
  mode: process.env.WAVE1_MODE,
  httpsEnabled: process.env.WAVE1_HTTPS_PROFILE === "1",
  composeFile: process.env.COMPOSE_FILE,
  composeProject: process.env.COMPOSE_PROJECT,
  ports: {
    postgres: Number(process.env.WAVE1_PG_PORT),
    redis: Number(process.env.WAVE1_REDIS_PORT),
    api: Number(process.env.WAVE1_API_PORT),
    web: Number(process.env.WAVE1_WEB_PORT),
    admin: Number(process.env.WAVE1_ADMIN_PORT),
    https: Number(process.env.WAVE1_HTTPS_PORT)
  },
  pids: JSON.parse(process.env.PIDS_JSON)
};
fs.writeFileSync(process.env.STATE_FILE, JSON.stringify(state, null, 2) + "\n", { mode: 0o600 });
'
}

append_pid_json() {
  local current_json="$1"
  local name="$2"
  local pid="$3"
  local port="$4"
  local run_token="$5"
  node -e '
const { execFileSync } = require("node:child_process");
const arr = JSON.parse(process.argv[1] || "[]");
const name = process.argv[2];
const pid = Number(process.argv[3]);
const port = Number(process.argv[4]);
const runToken = process.argv[5] || "";
let cmd = "";
let startTime = "";
try {
  cmd = execFileSync("ps", ["-p", String(pid), "-o", "command="], { encoding: "utf8" }).trim();
  startTime = execFileSync("ps", ["-p", String(pid), "-o", "lstart="], { encoding: "utf8" }).trim();
} catch {}
arr.push({ name, pid, port, cmd, startTime, runToken });
console.log(JSON.stringify(arr));
' "$current_json" "$name" "$pid" "$port" "$run_token"
}

cleanup_pids_from_json() {
  local pids_json="$1"
  node -e '
const { execFileSync } = require("node:child_process");
const entries = JSON.parse(process.argv[1] || "[]").filter(
  (e) => e && Number.isInteger(e.pid) && e.pid > 1
);
if (entries.length === 0) process.exit(0);

const verifiedRoots = [];
for (const entry of entries) {
  // Fail-closed: require exact command, immutable OS kernel lstart, and per-run WAVE1_RUN_TOKEN.
  if (!entry.cmd || !entry.startTime || !entry.runToken) {
    console.error(`Skipping PID ${entry.pid} (${entry.name}): missing required identity tuple (fail-closed)`);
    continue;
  }
  let actualCmd = "";
  let actualStart = "";
  let actualEnvCmd = "";
  try {
    actualCmd = execFileSync("ps", ["-p", String(entry.pid), "-o", "command="], { encoding: "utf8" }).trim();
    actualStart = execFileSync("ps", ["-p", String(entry.pid), "-o", "lstart="], { encoding: "utf8" }).trim();
    actualEnvCmd = execFileSync("ps", ["eww", "-p", String(entry.pid), "-o", "command="], { encoding: "utf8" });
  } catch {
    continue;
  }
  if (!actualCmd || !actualStart) continue;
  if (actualCmd !== entry.cmd) {
    console.error(`Skipping PID ${entry.pid} (${entry.name}): command mismatch expected=${entry.cmd} actual=${actualCmd}`);
    continue;
  }
  if (actualStart !== entry.startTime) {
    console.error(`Skipping PID ${entry.pid} (${entry.name}): startTime mismatch expected=${entry.startTime} actual=${actualStart}`);
    continue;
  }
  if (!actualEnvCmd.includes(`WAVE1_RUN_TOKEN=${entry.runToken}`)) {
    console.error(`Skipping PID ${entry.pid} (${entry.name}): runToken mismatch expected=${entry.runToken}`);
    continue;
  }
  verifiedRoots.push(entry.pid);
}
if (verifiedRoots.length === 0) process.exit(0);

const collectTree = (seedPids) => {
  const seen = new Set(seedPids);
  try {
    const out = execFileSync("ps", ["-axo", "pid=,ppid="], { encoding: "utf8" });
    const edges = out.split(/\r?\n/).map((l) => l.trim().split(/\s+/).map(Number)).filter(([p, pp]) => Number.isInteger(p) && Number.isInteger(pp));
    let added = true;
    while (added) {
      added = false;
      for (const [p, pp] of edges) {
        if (seen.has(pp) && !seen.has(p)) {
          seen.add(p);
          added = true;
        }
      }
    }
  } catch {}
  return Array.from(seen).filter((p) => p > 1).reverse();
};

const targets = collectTree(verifiedRoots);
for (const pid of targets) {
  try { process.kill(pid, "SIGTERM"); } catch {}
}
const deadline = Date.now() + 3000;
while (Date.now() < deadline) {
  if (!targets.some((pid) => { try { process.kill(pid, 0); return true; } catch { return false; } })) break;
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 100);
}
for (const pid of targets) {
  try { process.kill(pid, 0); process.kill(pid, "SIGKILL"); } catch {}
}
' "$pids_json" || true
}

cmd_up() {
  mkdir -p "$EVIDENCE_DIR" "$LOG_DIR" "$BIN_DIR"

  if [[ -f "$STATE_FILE" ]]; then
    local alive_check
    alive_check="$(node -e '
const fs = require("node:fs");
const state = JSON.parse(fs.readFileSync(process.argv[1], "utf8"));
const alive = [];
for (const p of state.pids || []) {
  try { process.kill(p.pid, 0); alive.push(`${p.name}:${p.pid}`); } catch {}
}
console.log(alive.join(","));
' "$STATE_FILE" 2>/dev/null || true)"
    if [[ -n "$alive_check" ]]; then
      echo "REFUSING STARTUP: existing wave1 runtime state ($STATE_FILE) has live processes: $alive_check. Run 'down' first." >&2
      exit 1
    fi
    rm -f "$STATE_FILE"
  fi

  if [[ "$MODE" == "full" && ! -f "$REPO_ROOT/apps/admin/package.json" ]]; then
    echo "REFUSING STARTUP: apps/admin/package.json is missing; run with --mode api until Track B merges or merge Track B first." >&2
    exit 1
  fi

  require_ports_free

  COMPOSE_PROJECT_NAME="$COMPOSE_PROJECT" WAVE1_PG_PORT="$PG_PORT" WAVE1_REDIS_PORT="$REDIS_PORT" E2E_POSTGRES_PASSWORD="$E2E_PG_PASSWORD" docker compose -p "$COMPOSE_PROJECT" -f "$COMPOSE_FILE" up -d --wait

  local db_url="postgres://xtruyen:${E2E_PG_PASSWORD}@127.0.0.1:${PG_PORT}/novellathai_e2e_wave1?sslmode=disable"
  local redis_url="redis://127.0.0.1:${REDIS_PORT}/0"

  APP_ENV=test \
  DATABASE_URL="$db_url" \
  MIGRATIONS_DIR="$REPO_ROOT/apps/api/migrations" \
  WAVE1_FIXTURE_PASSWORD="$FIXTURE_PASSWORD" \
    go -C "$REPO_ROOT/apps/api" run ./cmd/wave1fixture >"$LOG_DIR/wave1fixture.log" 2>&1 || {
      cat "$LOG_DIR/wave1fixture.log" >&2 || true
      exit 1
    }

  go -C "$REPO_ROOT/apps/api" build -o "$BIN_DIR/wave1-api" ./cmd/api

  local cors_origins="http://localhost:${WEB_PORT},http://localhost:${ADMIN_PORT},http://127.0.0.1:${WEB_PORT},http://127.0.0.1:${ADMIN_PORT},https://novellathai.test:${HTTPS_PORT},https://admin.novellathai.test:${HTTPS_PORT},https://novellathai.test,https://admin.novellathai.test"
  local cookie_domain="${WAVE1_COOKIE_DOMAIN:-}"
  if [[ "$HTTPS_ENABLED" == "1" && -z "$cookie_domain" ]]; then
    cookie_domain=".novellathai.test"
  fi

  local run_id="wave1-$(date +%Y%m%d-%H%M%S)-$$-$RANDOM"
  local pids_json="[]"
  local api_pid="" web_pid="" admin_pid="" https_pid=""

  rollback_on_error() {
    cleanup_pids_from_json "$pids_json"
    E2E_POSTGRES_PASSWORD="$E2E_PG_PASSWORD" docker compose -p "$COMPOSE_PROJECT" -f "$COMPOSE_FILE" down -v --remove-orphans >/dev/null 2>&1 || true
    rm -f "$STATE_FILE"
  }
  trap rollback_on_error EXIT

  WAVE1_RUN_TOKEN="$run_id" \
  APP_ENV=test \
  HTTP_ADDR="127.0.0.1:${API_PORT}" \
  DATABASE_URL="$db_url" \
  REDIS_URL="$redis_url" \
  MIGRATIONS_DIR="$REPO_ROOT/apps/api/migrations" \
  SEED_SYNTHETIC=false \
  CORS_ORIGIN="$cors_origins" \
  COOKIE_DOMAIN="$cookie_domain" \
    "$BIN_DIR/wave1-api" >"$LOG_DIR/api.log" 2>&1 &
  api_pid=$!
  pids_json="$(append_pid_json "$pids_json" "api" "$api_pid" "$API_PORT" "$run_id")"
  wait_http_ok "http://127.0.0.1:${API_PORT}/readyz" "wave1-api" 60

  if [[ "$MODE" == "full" ]]; then
    API_INTERNAL_URL="http://127.0.0.1:${API_PORT}" \
    NEXT_PUBLIC_SITE_URL="http://localhost:${WEB_PORT}" \
    NEXT_PUBLIC_API_URL="${WAVE1_PUBLIC_API_URL:-}" \
      pnpm --dir "$REPO_ROOT" --filter @xtruyen/web build >"$LOG_DIR/web-build.log" 2>&1

    API_INTERNAL_URL="http://127.0.0.1:${API_PORT}" \
    NEXT_PUBLIC_SITE_URL="http://localhost:${ADMIN_PORT}" \
    NEXT_PUBLIC_API_URL="${WAVE1_PUBLIC_API_URL:-}" \
      pnpm --dir "$REPO_ROOT" --filter @novellathai/admin build >"$LOG_DIR/admin-build.log" 2>&1

    WAVE1_RUN_TOKEN="$run_id" \
    PORT="$WEB_PORT" \
    HOSTNAME="127.0.0.1" \
    API_INTERNAL_URL="http://127.0.0.1:${API_PORT}" \
    NEXT_PUBLIC_SITE_URL="http://localhost:${WEB_PORT}" \
    NEXT_PUBLIC_API_URL="${WAVE1_PUBLIC_API_URL:-}" \
      pnpm --dir "$REPO_ROOT" --filter @xtruyen/web exec next start -H 127.0.0.1 -p "$WEB_PORT" >"$LOG_DIR/web.log" 2>&1 &
    web_pid=$!
    pids_json="$(append_pid_json "$pids_json" "web" "$web_pid" "$WEB_PORT" "$run_id")"

    WAVE1_RUN_TOKEN="$run_id" \
    PORT="$ADMIN_PORT" \
    HOSTNAME="127.0.0.1" \
    API_INTERNAL_URL="http://127.0.0.1:${API_PORT}" \
    NEXT_PUBLIC_SITE_URL="http://localhost:${ADMIN_PORT}" \
    NEXT_PUBLIC_API_URL="${WAVE1_PUBLIC_API_URL:-}" \
      pnpm --dir "$REPO_ROOT" --filter @novellathai/admin exec next start -H 127.0.0.1 -p "$ADMIN_PORT" >"$LOG_DIR/admin.log" 2>&1 &
    admin_pid=$!
    pids_json="$(append_pid_json "$pids_json" "admin" "$admin_pid" "$ADMIN_PORT" "$run_id")"

    wait_http_ok "http://127.0.0.1:${WEB_PORT}/" "web" 120
    wait_http_ok "http://127.0.0.1:${ADMIN_PORT}/login" "admin" 120
  fi

  local cert_spki=""
  if [[ "$HTTPS_ENABLED" == "1" ]]; then
    https_pid="$(start_https_proxy "$run_id")"
    pids_json="$(append_pid_json "$pids_json" "https-proxy" "$https_pid" "$HTTPS_PORT" "$run_id")"
    for _ in $(seq 1 20); do
      if curl -k --noproxy '*' --silent --fail --output /dev/null "https://127.0.0.1:${HTTPS_PORT}/healthz" 2>/dev/null; then
        break
      fi
      sleep 0.25
    done
    kill -0 "$https_pid"
    cert_spki="$(openssl x509 -in "$CERT_DIR/novellathai.test.crt" -pubkey -noout | openssl pkey -pubin -outform der | openssl dgst -sha256 -binary | openssl base64)"
  fi

  trap - EXIT

  RUN_ID="$run_id" \
  WAVE1_MODE="$MODE" \
  WAVE1_HTTPS_PROFILE="$HTTPS_ENABLED" \
  COMPOSE_FILE="$COMPOSE_FILE" \
  COMPOSE_PROJECT="$COMPOSE_PROJECT" \
  WAVE1_PG_PORT="$PG_PORT" \
  WAVE1_REDIS_PORT="$REDIS_PORT" \
  WAVE1_API_PORT="$API_PORT" \
  WAVE1_WEB_PORT="$WEB_PORT" \
  WAVE1_ADMIN_PORT="$ADMIN_PORT" \
  WAVE1_HTTPS_PORT="$HTTPS_PORT" \
  PIDS_JSON="$pids_json" \
  STATE_FILE="$STATE_FILE" \
    write_state "$pids_json"

  echo "PASS wave1-runtime up: mode=$MODE https=$HTTPS_ENABLED state=$STATE_FILE"
}

cmd_verify() {
  if [[ ! -f "$STATE_FILE" ]]; then
    echo "FAIL wave1-runtime verify: state file missing ($STATE_FILE)" >&2
    exit 1
  fi

  local state_meta
  state_meta="$(node -e '
const fs = require("node:fs");
const state = JSON.parse(fs.readFileSync(process.argv[1], "utf8"));
for (const p of state.pids || []) {
  try { process.kill(p.pid, 0); } catch {
    console.error(`Run-owned process dead: ${p.name} (pid=${p.pid})`);
    process.exit(1);
  }
}
console.log(`${state.mode || "full"} ${state.httpsEnabled ? "1" : "0"} ${state.ports?.https || ""}`);
' "$STATE_FILE")"
  read -r state_mode state_https state_https_port <<< "$state_meta"
  MODE="$state_mode"
  if [[ "$HTTPS_ENABLED" != "1" && "$state_https" == "1" ]]; then
    HTTPS_ENABLED="1"
    if [[ -n "$state_https_port" ]]; then
      HTTPS_PORT="$state_https_port"
    fi
  fi

  local api_base="http://127.0.0.1:${API_PORT}"
  wait_http_ok "$api_base/healthz" "healthz" 10
  wait_http_ok "$api_base/readyz" "readyz" 10

  # Verify >= 55 seeded public stories and origin rejection
  node -e '
const assert = require("node:assert/strict");
(async () => {
  const base = process.argv[1];
  const res = await fetch(`${base}/v1/stories?pageSize=50`);
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.ok(body.data.pagination.total >= 55, `expected >= 55 public stories, got ${body.data.pagination.total}`);

  const okCors = await fetch(`${base}/v1/home`, { headers: { Origin: `http://localhost:${process.argv[2]}` } });
  assert.equal(okCors.headers.get("access-control-allow-origin"), `http://localhost:${process.argv[2]}`);
  assert.equal(okCors.headers.get("access-control-allow-credentials"), "true");

  const badCors = await fetch(`${base}/v1/home`, { headers: { Origin: "https://evilnovellathai.com" } });
  assert.equal(badCors.headers.get("access-control-allow-origin"), null);

  const csrfRes = await fetch(`${base}/v1/auth/csrf`);
  const setCookie = csrfRes.headers.get("set-cookie") || "";
  const csrfToken = (await csrfRes.json()).data.csrfToken;

  const badPost = await fetch(`${base}/v1/auth/login`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "Origin": "https://evilnovellathai.com",
      "Cookie": setCookie.split(";")[0],
      "X-CSRF-Token": csrfToken
    },
    body: JSON.stringify({ email: "reader@novellathai.test", password: "wrong-password" })
  });
  assert.equal(badPost.status, 403);
  const badJson = await badPost.json();
  assert.equal(badJson.error.code, "ORIGIN_FORBIDDEN");
  console.log(`PASS api runtime checks: publicStories=${body.data.pagination.total}, cors+origin=ok`);
})().catch((err) => { console.error(err); process.exit(1); });
' "$api_base" "$WEB_PORT"

  if [[ "$MODE" == "full" ]]; then
    local cert_spki=""
    if [[ "$HTTPS_ENABLED" == "1" && -f "$CERT_DIR/novellathai.test.crt" ]]; then
      cert_spki="$(openssl x509 -in "$CERT_DIR/novellathai.test.crt" -pubkey -noout | openssl pkey -pubin -outform der | openssl dgst -sha256 -binary | openssl base64)"
    fi
    API_BASE_URL="$api_base" \
    WEB_BASE_URL="http://localhost:${WEB_PORT}" \
    ADMIN_BASE_URL="http://localhost:${ADMIN_PORT}" \
    HTTPS_PROXY_PORT="$([[ "$HTTPS_ENABLED" == "1" ]] && echo "$HTTPS_PORT" || echo "")" \
    HTTPS_TLS_SPKI="$cert_spki" \
    WAVE1_FIXTURE_PASSWORD="$FIXTURE_PASSWORD" \
      node --test "$REPO_ROOT/scripts/wave1-integration.cdp.test.mjs"
  fi
}

cmd_down() {
  if [[ ! -f "$STATE_FILE" ]]; then
    echo "No wave1 runtime state file at $STATE_FILE; leaving all other processes untouched."
    exit 0
  fi

  local pids_json compose_file compose_project
  pids_json="$(node -e 'const fs=require("node:fs"); const s=JSON.parse(fs.readFileSync(process.argv[1],"utf8")); console.log(JSON.stringify(s.pids||[]));' "$STATE_FILE")"
  compose_file="$(node -e 'const fs=require("node:fs"); const s=JSON.parse(fs.readFileSync(process.argv[1],"utf8")); console.log(s.composeFile||"");' "$STATE_FILE")"
  compose_project="$(node -e 'const fs=require("node:fs"); const s=JSON.parse(fs.readFileSync(process.argv[1],"utf8")); console.log(s.composeProject||"");' "$STATE_FILE")"
  compose_project="${compose_project:-$COMPOSE_PROJECT}"

  cleanup_pids_from_json "$pids_json"

  if [[ -n "$compose_file" && -f "$compose_file" ]]; then
    E2E_POSTGRES_PASSWORD="$E2E_PG_PASSWORD" docker compose -p "$compose_project" -f "$compose_file" down -v --remove-orphans
  fi

  rm -f "$STATE_FILE"
  echo "PASS wave1-runtime down: tore down run-owned processes and $compose_project only"
}

case "$ACTION" in
  up) cmd_up ;;
  verify) cmd_verify ;;
  down) cmd_down ;;
  *)
    usage >&2
    exit 2
    ;;
esac
