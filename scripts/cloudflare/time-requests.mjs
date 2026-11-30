// Times requests to a running SignuDoc, to compare deployments of it, such
// as a Worker with and without `placement` next to its database
// (docs/cloudflare-workers.md, "Measuring placement").
//
//   SIGNUDOC_API_KEY=sdk_… node scripts/cloudflare/time-requests.mjs \
//     https://signudoc-ci.example.workers.dev --save no-placement.json
//   node scripts/cloudflare/time-requests.mjs --compare no-placement.json placement.json
//
// Each round requests every path once, one after another, after warm-up
// rounds that are not counted (a new isolate, and a database woken from
// sleep, would otherwise land in the first figures). It reports the time to
// the first byte of each response, which is where the server's work shows;
// the rest is the body's download.
//
// SIGNUDOC_API_KEY is a "read" API key (Settings, API keys), read from the
// environment so it stays out of shell history. Without it only the sign-in
// page is timed. Each round uses three API calls, and an API key may make
// 600 every 10 minutes.
//
// Options: --rounds <n> (default 20), --warmup <n> (default 2),
// --pause <ms> between requests (default 200), --save <file.json>.

import { readFile, writeFile } from "node:fs/promises";
import { parseArgs } from "node:util";

const PATHS = [
  {
    path: "/login",
    needsKey: false,
    what: "sign-in page, rendered",
  },
  {
    path: "/api/v1/me",
    needsKey: true,
    what: "API key check",
  },
  {
    path: "/api/v1/envelopes?limit=20",
    needsKey: true,
    what: "envelope list",
  },
  {
    path: "/api/v1/templates",
    needsKey: true,
    what: "template list",
  },
];

const API_CALLS_PER_ROUND = PATHS.filter((entry) => entry.needsKey).length;
const API_KEY_RATE_LIMIT = 600;

function fail(message) {
  console.error(message);
  process.exit(1);
}

function percentile(sorted, fraction) {
  return sorted[Math.max(0, Math.ceil(fraction * sorted.length) - 1)];
}

function summarize(times) {
  const sorted = [...times].sort((a, b) => a - b);
  return {
    median: percentile(sorted, 0.5),
    p90: percentile(sorted, 0.9),
    min: sorted[0],
    max: sorted[sorted.length - 1],
  };
}

function label(path) {
  const entry = PATHS.find((candidate) => candidate.path === path);
  return entry ? `${path} (${entry.what})` : path;
}

function ms(value) {
  return value === undefined ? "-" : Math.round(value).toString();
}

function printTable(header, rows) {
  const widths = header.map((title, column) =>
    Math.max(title.length, ...rows.map((row) => row[column].length)),
  );
  const line = (cells) =>
    cells
      .map((cell, column) =>
        column === 0
          ? cell.padEnd(widths[column])
          : cell.padStart(widths[column]),
      )
      .join("  ");
  console.log(line(header));
  for (const row of rows) {
    console.log(line(row));
  }
}

async function timeOne(url, headers) {
  const started = performance.now();
  const response = await fetch(url, {
    headers,
    redirect: "manual",
    cache: "no-store",
  });
  const firstByte = performance.now() - started;
  await response.arrayBuffer();
  return {
    status: response.status,
    firstByte,
    total: performance.now() - started,
    // The data centre that answered, from the end of the Ray ID, and where
    // the Worker ran when Cloudflare places it elsewhere.
    colo: response.headers.get("cf-ray")?.split("-").pop() ?? null,
    placement: response.headers.get("cf-placement"),
  };
}

function sleep(milliseconds) {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}

async function measure(baseUrl, options) {
  const apiKey = process.env.SIGNUDOC_API_KEY?.trim() ?? "";
  const paths = PATHS.filter((entry) => apiKey || !entry.needsKey);
  if (!apiKey) {
    console.log(
      "SIGNUDOC_API_KEY is not set, so only the sign-in page is timed.\n",
    );
  } else if (
    (options.rounds + options.warmup) * API_CALLS_PER_ROUND >
    API_KEY_RATE_LIMIT
  ) {
    fail(
      `That many rounds would pass the API key's limit of ${API_KEY_RATE_LIMIT} calls in 10 minutes.`,
    );
  }

  const results = Object.fromEntries(
    paths.map((entry) => [entry.path, { firstByte: [], total: [] }]),
  );
  const colos = new Set();
  const placements = new Set();

  for (let round = 0; round < options.warmup + options.rounds; round++) {
    const counted = round >= options.warmup;
    for (const entry of paths) {
      const headers = entry.needsKey
        ? { authorization: `Bearer ${apiKey}` }
        : {};
      const result = await timeOne(new URL(entry.path, baseUrl), headers);
      if (result.status >= 400) {
        fail(
          `GET ${entry.path} answered ${result.status}.${
            entry.needsKey
              ? " Check SIGNUDOC_API_KEY (a read key for this site)."
              : ""
          }`,
        );
      }
      if (counted) {
        results[entry.path].firstByte.push(result.firstByte);
        results[entry.path].total.push(result.total);
        if (result.colo) colos.add(result.colo);
        if (result.placement) placements.add(result.placement);
      }
      await sleep(options.pause);
    }
    process.stdout.write(
      counted ? "." : round === options.warmup - 1 ? "w\n" : "w",
    );
  }
  process.stdout.write("\n\n");

  return {
    url: baseUrl,
    measuredAt: new Date().toISOString(),
    rounds: options.rounds,
    colos: [...colos],
    placements: [...placements],
    results,
  };
}

function report(run) {
  console.log(`${run.url}, ${run.rounds} rounds, ${run.measuredAt}`);
  console.log(`Answered from: ${run.colos.join(", ") || "unknown"}`);
  console.log(
    `cf-placement: ${run.placements.join(", ") || "none (the Worker ran where it was answered)"}\n`,
  );
  printTable(
    ["Time to first byte (ms)", "median", "p90", "min", "max"],
    Object.entries(run.results).map(([path, times]) => {
      const stats = summarize(times.firstByte);
      return [
        label(path),
        ms(stats.median),
        ms(stats.p90),
        ms(stats.min),
        ms(stats.max),
      ];
    }),
  );
}

async function compare(firstFile, secondFile) {
  const [first, second] = await Promise.all(
    [firstFile, secondFile].map(async (file) =>
      JSON.parse(await readFile(file, "utf8")),
    ),
  );
  console.log(`A: ${firstFile} (${first.url}, ${first.measuredAt})`);
  console.log(`   cf-placement: ${first.placements.join(", ") || "none"}`);
  console.log(`B: ${secondFile} (${second.url}, ${second.measuredAt})`);
  console.log(`   cf-placement: ${second.placements.join(", ") || "none"}\n`);
  printTable(
    ["Median time to first byte (ms)", "A", "B", "B - A", "change"],
    Object.keys(first.results)
      .filter((path) => second.results[path])
      .map((path) => {
        const a = summarize(first.results[path].firstByte).median;
        const b = summarize(second.results[path].firstByte).median;
        return [
          label(path),
          ms(a),
          ms(b),
          `${b >= a ? "+" : ""}${ms(b - a)}`,
          `${b >= a ? "+" : ""}${Math.round(((b - a) / a) * 100)}%`,
        ];
      }),
  );
}

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    compare: { type: "boolean", default: false },
    rounds: { type: "string", default: "20" },
    warmup: { type: "string", default: "2" },
    pause: { type: "string", default: "200" },
    save: { type: "string" },
  },
});

if (values.compare) {
  if (positionals.length !== 2) {
    fail("Usage: time-requests.mjs --compare <first.json> <second.json>");
  }
  await compare(positionals[0], positionals[1]);
} else {
  if (positionals.length !== 1 || !URL.canParse(positionals[0])) {
    fail(
      "Usage: SIGNUDOC_API_KEY=sdk_… time-requests.mjs <site URL> [--rounds 20] [--save file.json]",
    );
  }
  const options = {
    rounds: Number.parseInt(values.rounds, 10),
    warmup: Number.parseInt(values.warmup, 10),
    pause: Number.parseInt(values.pause, 10),
  };
  if (
    !(options.rounds >= 1) ||
    !(options.warmup >= 0) ||
    !(options.pause >= 0)
  ) {
    fail("--rounds must be at least 1, and --warmup and --pause at least 0.");
  }
  const run = await measure(positionals[0], options);
  report(run);
  if (values.save) {
    await writeFile(values.save, `${JSON.stringify(run, null, 2)}\n`);
    console.log(`\nSaved to ${values.save}.`);
  }
}
