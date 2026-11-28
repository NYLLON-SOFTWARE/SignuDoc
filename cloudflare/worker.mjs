// The Worker entry for Cloudflare deployments (wrangler.jsonc "main").
//
// Requests are handled by the worker `opennextjs-cloudflare build` generates.
// This adds a `scheduled` handler so Cron Triggers can do what Vercel Cron
// does from vercel.json: call the internal job routes. Each schedule in
// wrangler.jsonc "triggers.crons" must be listed in JOBS below.
//
// The routes are called in-process through the same fetch handler, with
// CRON_SECRET (or RETENTION_JOB_SECRET) as the bearer token when one is set,
// exactly as Vercel calls them.

import openNextWorker from "../.open-next/worker.js";

/** Cron expression (as written in wrangler.jsonc) -> route it runs. */
const JOBS = {
  "0 8 * * *": "/api/internal/backup",
  "0 9 * * *": "/api/internal/retention",
  "30 9 * * *": "/api/internal/webhooks",
};

const worker = {
  fetch: openNextWorker.fetch,

  /**
   * @param {{ cron: string, scheduledTime: number }} controller
   * @param {Record<string, unknown>} env
   * @param {{ waitUntil(promise: Promise<unknown>): void }} ctx
   */
  async scheduled(controller, env, ctx) {
    const path = JOBS[controller.cron];

    if (!path) {
      throw new Error(
        `No job is set up for the schedule "${controller.cron}". Add it to JOBS in cloudflare/worker.mjs.`,
      );
    }

    const secret = env.CRON_SECRET || env.RETENTION_JOB_SECRET;
    const base =
      typeof env.APP_URL === "string" && env.APP_URL
        ? env.APP_URL
        : "https://localhost";
    const response = await openNextWorker.fetch(
      new Request(new URL(path, base), {
        headers:
          typeof secret === "string" && secret
            ? { authorization: `Bearer ${secret}` }
            : {},
      }),
      env,
      ctx,
    );
    const body = await response.text();

    console.log(
      `[cron] ${controller.cron} ${path} -> ${String(response.status)} ${body.slice(0, 500)}`,
    );

    // A thrown error marks the run as failed in the Cron Triggers log.
    if (!response.ok) {
      throw new Error(`${path} answered HTTP ${String(response.status)}.`);
    }
  },
};

export default worker;
