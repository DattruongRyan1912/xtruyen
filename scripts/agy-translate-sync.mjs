#!/usr/bin/env node
import fs from "node:fs/promises";
import path from "node:path";

function printHelp() {
  console.log(`Usage:
  node scripts/agy-translate-sync.mjs pull --out <file.json> [--api <url>] [--language th] [--story <slug>] [--limit 20]
  node scripts/agy-translate-sync.mjs push --in <file.json> [--api <url>]

Environment:
  WORKER_INTERNAL_TOKEN  Required internal token sent via X-Internal-Token header
  API_INTERNAL_URL       Optional fallback API base URL (default: http://127.0.0.1:8080)`);
}

function parseArgs(argv) {
  const [command, ...rest] = argv;
  const opts = {};
  for (let i = 0; i < rest.length; i += 1) {
    const arg = rest[i];
    if (arg === "--help" || arg === "-h") {
      opts.help = true;
      continue;
    }
    if (!arg.startsWith("--")) {
      throw new Error(`Unexpected positional argument: ${arg}`);
    }
    const eqIndex = arg.indexOf("=");
    if (eqIndex !== -1) {
      const key = arg.slice(2, eqIndex);
      opts[key] = arg.slice(eqIndex + 1);
      continue;
    }
    const key = arg.slice(2);
    const next = rest[i + 1];
    if (next === undefined || next.startsWith("--")) {
      throw new Error(`Missing value for --${key}`);
    }
    opts[key] = next;
    i += 1;
  }
  return { command, opts };
}

async function runPull(opts, apiBase, token) {
  const outFile = opts.out;
  if (!outFile) {
    throw new Error("pull requires --out <file.json>");
  }
  const language = opts.language || "th";
  const limit = Number(opts.limit ?? "20");
  if (!Number.isInteger(limit) || limit <= 0) {
    throw new Error(`Invalid --limit value: ${opts.limit}`);
  }

  const params = new URLSearchParams();
  params.set("language", language);
  params.set("limit", String(limit));
  if (opts.story) {
    params.set("story_slug", opts.story);
  }

  const url = `${apiBase}/v1/internal/translations/pending?${params.toString()}`;
  const res = await fetch(url, {
    method: "GET",
    headers: {
      Accept: "application/json",
      "X-Internal-Token": token,
    },
  });

  const payload = await res.json().catch(() => null);
  if (!res.ok) {
    const errMsg = payload?.error?.message || `HTTP ${res.status}`;
    throw new Error(`GET ${url} failed: ${errMsg}`);
  }

  const data = payload?.data ?? payload ?? {};
  const items = Array.isArray(data) ? data : Array.isArray(data.items) ? data.items : [];

  const resolvedOut = path.resolve(process.cwd(), outFile);
  await fs.mkdir(path.dirname(resolvedOut), { recursive: true });
  await fs.writeFile(
    resolvedOut,
    JSON.stringify(
      {
        language,
        pulledAt: new Date().toISOString(),
        items,
      },
      null,
      2
    ) + "\n",
    "utf8"
  );

  console.log(JSON.stringify({ action: "pull", count: items.length, out: resolvedOut, language }));
}

async function runPush(opts, apiBase, token) {
  const inFile = opts.in;
  if (!inFile) {
    throw new Error("push requires --in <file.json>");
  }

  const resolvedIn = path.resolve(process.cwd(), inFile);
  const rawText = await fs.readFile(resolvedIn, "utf8");
  const parsed = JSON.parse(rawText);
  const rawItems = Array.isArray(parsed) ? parsed : Array.isArray(parsed?.items) ? parsed.items : null;
  if (!rawItems) {
    throw new Error("Input JSON must be an array or an object with an 'items' array");
  }

  const items = rawItems.map((item, idx) => {
    if (!item || typeof item !== "object") {
      throw new Error(`Item at index ${idx} is not an object`);
    }
    const {
      storySlug,
      chapterSlug,
      language = "th",
      translatedTitle,
      translatedText,
      sourceChecksum,
      expectedVersion,
      currentVersion,
    } = item;
    if (!storySlug || !chapterSlug || typeof translatedTitle !== "string" || typeof translatedText !== "string") {
      throw new Error(`Item at index ${idx} missing required fields (storySlug, chapterSlug, translatedTitle, translatedText)`);
    }
    const resolvedVersion = Number(expectedVersion ?? currentVersion ?? 0);
    if (!Number.isInteger(resolvedVersion) || resolvedVersion < 0) {
      throw new Error(`Item at index ${idx} has invalid version (${String(expectedVersion ?? currentVersion)})`);
    }
    return {
      storySlug,
      chapterSlug,
      language,
      translatedTitle,
      translatedText,
      sourceChecksum: sourceChecksum ?? "",
      expectedVersion: resolvedVersion,
    };
  });

  const url = `${apiBase}/v1/internal/translations/push`;
  const res = await fetch(url, {
    method: "POST",
    headers: {
      Accept: "application/json",
      "Content-Type": "application/json",
      "X-Internal-Token": token,
    },
    body: JSON.stringify({ items }),
  });

  const payload = await res.json().catch(() => null);
  if (!res.ok) {
    const errMsg = payload?.error?.message || `HTTP ${res.status}`;
    throw new Error(`POST ${url} failed: ${errMsg}`);
  }

  const data = payload?.data ?? payload ?? {};
  const accepted = Array.isArray(data.accepted) ? data.accepted : [];
  const conflicts = Array.isArray(data.conflicts) ? data.conflicts : [];
  console.log(JSON.stringify({ action: "push", submitted: items.length, accepted, conflicts }));
}

async function main() {
  const { command, opts } = parseArgs(process.argv.slice(2));
  if (!command || command === "--help" || command === "-h" || opts.help) {
    printHelp();
    process.exit(0);
  }

  const token = (process.env.WORKER_INTERNAL_TOKEN || "").trim();
  if (!token) {
    throw new Error("WORKER_INTERNAL_TOKEN environment variable is required");
  }

  const apiBase = (
    opts.api ||
    process.env.API_INTERNAL_URL ||
    process.env.API_URL ||
    "http://127.0.0.1:8080"
  ).replace(/\/+$/, "");

  if (command === "pull") {
    await runPull(opts, apiBase, token);
    return;
  }
  if (command === "push") {
    await runPush(opts, apiBase, token);
    return;
  }

  throw new Error(`Unknown command: ${command}. Expected 'pull' or 'push'.`);
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : String(err));
  process.exit(1);
});
