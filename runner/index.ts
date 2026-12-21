import { chromium, type Browser } from "playwright";
import { claimAgentRun, expireAgentRuns, failAgentRun, finishAgentRun, type AgentStep } from "../src/server/agent-runs";
import { database } from "../src/server/auth";
import { modelProviders } from "../src/server/model";
import { modelDecide, runAgent } from "./agent";

const concurrency = Math.max(1, Math.min(8, Number(process.env.TRACE_RUNNER_CONCURRENCY) || 2));
const pollMs = 3_000;

let stopping = false;
let wake: (() => void) | null = null;
const active = new Set<Promise<void>>();

function log(message: string, fields: Record<string, unknown> = {}) {
  console.log(JSON.stringify({ at: new Date().toISOString(), message, ...fields }));
}

async function main() {
  if (!modelProviders().length) throw new Error("Set OPENROUTER_API_KEY or GROQ_API_KEY before starting the runner.");
  const decide = modelDecide();
  let browser: Browser = await chromium.launch({ args: ["--disable-dev-shm-usage"] });
  log("runner started", { concurrency });

  // NOTIFY from the app wakes the loop; polling covers missed notifications and expired leases.
  const listener = await database().connect();
  await listener.query("LISTEN agent_run");
  listener.on("notification", () => wake?.());

  for (const signal of ["SIGINT", "SIGTERM"] as const) {
    process.on(signal, () => {
      log("stopping, waiting for active runs", { active: active.size });
      stopping = true;
      wake?.();
    });
  }

  while (!stopping) {
    if (!browser.isConnected()) browser = await chromium.launch({ args: ["--disable-dev-shm-usage"] });
    if (active.size >= concurrency) {
      await Promise.race(active);
      continue;
    }
    await expireAgentRuns();
    const run = await claimAgentRun();
    if (!run) {
      await new Promise<void>((resolve) => {
        wake = resolve;
        setTimeout(resolve, pollMs);
      });
      wake = null;
      continue;
    }
    const job = (async () => {
      const steps: AgentStep[] = [];
      const started = Date.now();
      log("run claimed", { run: run.id, attempt: run.attempts });
      try {
        const result = await runAgent(browser, run.task, run.site_url, decide, steps);
        await finishAgentRun(run.id, result);
        log("run finished", { run: run.id, status: result.status, steps: steps.length, ms: Date.now() - started });
      } catch (error) {
        const message = error instanceof Error ? error.message.split("\n")[0] : String(error);
        await failAgentRun(run.id, run.attempts, message, steps).catch(() => {});
        log("run errored", { run: run.id, error: message });
      }
    })();
    active.add(job);
    job.finally(() => active.delete(job));
  }

  await Promise.allSettled(active);
  listener.release();
  await browser.close();
  await database().end();
  log("runner stopped");
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
