export type Scenario = {
  kind: "scenario";
  prompt: string;
  judge: { check: string; contains: string; weight?: number }[];
  minScore?: number;
};

export type Agent = (input: {
  id: string; prompt: string; attempt: number; signal: AbortSignal;
}) => Promise<string>;

const attemptTimeout = 30_000;
const answerLimit = 64 * 1024;

// Only fixed diagnostics from the built-in adapters may cross the agent boundary.
// Arbitrary provider response bodies and custom adapter errors may contain secrets.
export class ModelRequestError extends Error {
  constructor(status: number) {
    super(status === 401 || status === 403 ? "Check the provider API key and model access."
      : status === 429 ? "Provider rate limit reached. Check your quota or retry later."
      : status === 200 ? "The model returned an incomplete answer."
      : `Provider returned HTTP ${status}. Check the selected model and context size.`);
  }
}

function fields(value: unknown, allowed: string[]): asserts value is Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value) ||
      ![Object.prototype, null].includes(Object.getPrototypeOf(value)) ||
      Reflect.ownKeys(value).some(key => typeof key !== "string" || !allowed.includes(key) ||
        !Object.hasOwn(Object.getOwnPropertyDescriptor(value, key)!, "value"))) {
    throw new Error("Invalid scenario fields");
  }
}

function text(value: unknown, limit: number): value is string {
  return typeof value === "string" && value.length <= limit && !!value.trim();
}

export function parseScenario(input: unknown): Scenario {
  fields(input, ["kind", "prompt", "judge", "minScore"]);
  const { kind, prompt, judge } = input;
  const minScore = Object.hasOwn(input, "minScore") ? input.minScore : 100;
  if (kind !== "scenario" || !text(prompt, 2000)) throw new Error("Invalid scenario kind or prompt");
  if (typeof minScore !== "number" || !Number.isInteger(minScore) || minScore < 0 || minScore > 100) {
    throw new Error("Scenario minScore must be an integer from 0 to 100");
  }
  if (!Array.isArray(judge) || judge.length < 1 || judge.length > 10 ||
      Reflect.ownKeys(judge).length !== judge.length + 1) {
    throw new Error("Expected 1–10 scenario checks");
  }
  const labels = new Set<string>();
  // Read data properties only; suite input cannot supply getters or iterators.
  const checks = Array.from({ length: judge.length }, (_, index) => {
    const item: unknown = Object.getOwnPropertyDescriptor(judge, index)?.value;
    fields(item, ["check", "contains", "weight"]);
    const { check, contains, weight } = item;
    if (!text(check, 120) || /\p{Cc}/u.test(check) || labels.has(check)) {
      throw new Error("Invalid or duplicate scenario check label");
    }
    labels.add(check);
    if (!text(contains, 500)) throw new Error("Invalid scenario literal");
    if (!Object.hasOwn(item, "weight")) return { check, contains };
    if (typeof weight !== "number" || !Number.isFinite(weight) || weight <= 0 || weight > 100) {
      throw new Error("Scenario weight must be positive and at most 100");
    }
    return { check, contains, weight };
  });
  return { kind, prompt, judge: checks, minScore };
}

async function runAttempt(id: string, { prompt, judge }: Scenario, agent: Agent, attempt: number) {
  const controller = new AbortController();
  // Bound the wait even when a custom agent ignores its signal.
  let timer: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      reject(new Error("Timeout"));
      controller.abort();
    }, attemptTimeout);
  });
  let answer: string;
  try {
    answer = await Promise.race([agent({ id, prompt, attempt, signal: controller.signal }), deadline]);
  } catch (error) {
    const detail = controller.signal.aborted ? "Scenario agent timed out" : "Scenario agent failed";
    const hint = error instanceof ModelRequestError ? ` ${error.message}` : "";
    throw new Error(`${detail} for ${id} (attempt ${attempt}).${hint}`);
  } finally {
    clearTimeout(timer);
  }
  if (!text(answer, answerLimit)) throw new Error("Invalid or oversized scenario answer");

  let earned = 0;
  let total = 0;
  const checks = judge.map(({ check, contains, weight = 1 }) => {
    const passed = answer.includes(contains);
    total += weight;
    if (passed) earned += weight;
    return { check, passed };
  });
  // A missed check can disappear even before rounding when its weight is tiny.
  const score = checks.every(check => check.passed) ? 100 : Math.min(99, Math.round(100 * earned / total));
  return { score, checks };
}

export async function evaluateScenario(id: string, scenario: Scenario, agent: Agent, runs: number) {
  if (![1, 3, 5].includes(runs)) throw new Error("Scenario runs must be 1, 3 or 5");
  const parsed = parseScenario(scenario);
  const threshold = parsed.minScore ?? 100;
  const results = [];
  for (let attempt = 1; attempt <= runs; attempt++) {
    results.push(await runAttempt(id, parsed, agent, attempt));
  }
  const attempts = results.map(result => result.score);
  // Stable sort keeps equal scores in call order and their checks together.
  const { score, checks } = results.sort((a, b) => a.score - b.score)[Math.floor(runs / 2)];
  return {
    passed: score >= threshold, expected: `Scenario score ≥ ${threshold}%`, observed: `${score}%`,
    score, attempts, checks,
  };
}
