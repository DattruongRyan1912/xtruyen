#!/usr/bin/env node
import { execFileSync } from "node:child_process";
import process from "node:process";

const TRACK_A_PREFIXES = ["apps/web/"];
const TRACK_B_PREFIXES = ["apps/admin/"];
const TRACK_C_EXACT = new Set([
  "package.json",
  "pnpm-workspace.yaml",
  "pnpm-lock.yaml",
  "apps/api/cmd/api/main.go",
  "apps/api/cmd/api/main_test.go",
  "apps/api/cmd/wave1fixture/main.go",
  "apps/api/cmd/wave1fixture/main_test.go",
  "apps/api/internal/httpapi/handler.go",
  "apps/api/internal/httpapi/origin_policy.go",
  "apps/api/internal/httpapi/origin_policy_test.go",
  "apps/api/internal/httpapi/cookie_policy_test.go",
  "apps/api/internal/httpapi/admin_rbac_test.go",
  "apps/api/internal/repository/postgres.go",
  "apps/api/internal/repository/postgres_accounts.go",
  "apps/api/internal/repository/postgres_admin.go",
  "deploy/.env.example",
  "deploy/Dockerfile.web",
  "deploy/Dockerfile.admin",
  "deploy/compose.yaml",
  "deploy/compose.e2e.yaml",
  "deploy/caddy-site.caddyfile",
  "docs/api/openapi.json",
  "docs/api/README.md",
  "scripts/wave1-scope-check.mjs",
  "scripts/wave1-runtime.sh",
  "scripts/wave1-integration.cdp.test.mjs",
]);

const GLOBAL_FORBIDDEN_PREFIXES = ["apps/api/migrations/", "apps/worker/"];

function assertDisjointPartitions() {
  for (const file of TRACK_C_EXACT) {
    if (TRACK_A_PREFIXES.some((p) => file.startsWith(p))) {
      throw new Error(`Scope partition overlap between Track A and Track C: ${file}`);
    }
    if (TRACK_B_PREFIXES.some((p) => file.startsWith(p))) {
      throw new Error(`Scope partition overlap between Track B and Track C: ${file}`);
    }
    if (GLOBAL_FORBIDDEN_PREFIXES.some((p) => file.startsWith(p))) {
      throw new Error(`Track C allowlist touches globally forbidden path: ${file}`);
    }
  }
}

function parseArgs(argv) {
  let base = "";
  let track = "";
  let json = false;
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--base") {
      base = argv[++i] ?? "";
    } else if (arg === "--track") {
      track = argv[++i] ?? "";
    } else if (arg === "--json") {
      json = true;
    } else if (arg === "-h" || arg === "--help") {
      console.log("Usage: node scripts/wave1-scope-check.mjs --base <sha> --track A|B|C|integrated [--json]");
      process.exit(0);
    } else {
      throw new Error(`Unknown argument: ${arg}`);
    }
  }
  if (!base) throw new Error("Missing required --base <sha>");
  if (!["A", "B", "C", "integrated"].includes(track)) {
    throw new Error(`Invalid --track ${JSON.stringify(track)}; expected A, B, C, or integrated`);
  }
  return { base, track, json };
}

function gitLines(args) {
  const out = execFileSync("git", args, { encoding: "utf8" });
  return out
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
}

function collectChangedPaths(base) {
  const committed = gitLines(["diff", "--name-only", `${base}..HEAD`]);
  const unstaged = gitLines(["diff", "--name-only"]);
  const staged = gitLines(["diff", "--cached", "--name-only"]);
  const untracked = gitLines(["ls-files", "--others", "--exclude-standard"]);
  return [...new Set([...committed, ...unstaged, ...staged, ...untracked])].sort();
}

function isAllowedForTrack(filePath, track) {
  if (GLOBAL_FORBIDDEN_PREFIXES.some((p) => filePath.startsWith(p))) {
    return { allowed: false, reason: "forbidden Wave 1 path (migrations/worker)" };
  }
  const inA = TRACK_A_PREFIXES.some((p) => filePath.startsWith(p));
  const inB = TRACK_B_PREFIXES.some((p) => filePath.startsWith(p));
  const inC = TRACK_C_EXACT.has(filePath);

  if (track === "A") {
    return inA ? { allowed: true } : { allowed: false, reason: "outside Track A (apps/web/) allowlist" };
  }
  if (track === "B") {
    return inB ? { allowed: true } : { allowed: false, reason: "outside Track B (apps/admin/) allowlist" };
  }
  if (track === "C") {
    return inC ? { allowed: true } : { allowed: false, reason: "outside Track C closed allowlist" };
  }
  if (track === "integrated") {
    return inA || inB || inC
      ? { allowed: true }
      : { allowed: false, reason: "outside integrated Wave 1 (A+B+C) allowlist" };
  }
  return { allowed: false, reason: "unknown track" };
}

try {
  assertDisjointPartitions();
  const { base, track, json } = parseArgs(process.argv.slice(2));
  const changed = collectChangedPaths(base);
  const violations = [];
  for (const filePath of changed) {
    const check = isAllowedForTrack(filePath, track);
    if (!check.allowed) {
      violations.push({ path: filePath, reason: check.reason });
    }
  }

  const report = {
    track,
    base,
    checkedCount: changed.length,
    changed,
    violations,
    ok: violations.length === 0,
  };

  if (json) {
    console.log(JSON.stringify(report, null, 2));
  } else if (report.ok) {
    console.log(`PASS wave1-scope-check: track=${track} base=${base} files=${changed.length} violations=0`);
    for (const filePath of changed) {
      console.log(`  + ${filePath}`);
    }
  } else {
    console.error(`FAIL wave1-scope-check: track=${track} base=${base} violations=${violations.length}`);
    for (const v of violations) {
      console.error(`  ! ${v.path}: ${v.reason}`);
    }
  }

  process.exit(report.ok ? 0 : 1);
} catch (err) {
  console.error(`ERROR wave1-scope-check: ${err.message}`);
  process.exit(2);
}
