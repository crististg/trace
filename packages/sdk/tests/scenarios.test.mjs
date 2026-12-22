import assert from "node:assert/strict";
import test from "node:test";
import { evaluateScenario, parseScenario } from "../dist/scenarios.js";

const first = { check: "Setup", contains: " private.*Setup " };
const second = { check: "Verify", contains: "privateVerify" };
const scenario = { kind: "scenario", prompt: "privatePrompt", judge: [first, second] };

function privateError(error) {
  assert.ok(error instanceof Error);
  assert.doesNotMatch(error.stack, /private[A-Z.]/);
  assert.equal(error.cause, undefined);
  return true;
}

test("accepts inclusive limits, preserves exact literals and defaults to full credit", () => {
  const input = {
    ...scenario, prompt: "p".repeat(2000),
    judge: Array.from({ length: 10 }, (_, i) => ({
      check: String(i).repeat(120), contains: "x".repeat(500), weight: 100,
    })),
  };
  assert.deepEqual(parseScenario(input), { ...input, minScore: 100 });
  assert.deepEqual(parseScenario(scenario), { ...scenario, minScore: 100 });
});

test("rejects malformed scenarios without echoing fields or values", () => {
  for (const bad of [
    null, [], {}, { ...scenario, kind: "other" }, { ...scenario, privateField: true },
    { ...scenario, get prompt() { throw new Error("privateError"); } },
    { ...scenario, judge: Object.assign([first], { privateField: true }) },
    ...[null, 1, "", "  ", "p".repeat(2001)].map(prompt => ({ ...scenario, prompt })),
    ...[null, -1, 101, 0.1, NaN, "10"].map(minScore => ({ ...scenario, minScore })),
    ...[{}, [], Array(1), [null], [first, first], Array.from({ length: 11 }, (_, i) =>
      ({ ...first, check: String(i) }))].map(judge => ({ ...scenario, judge })),
  ]) assert.throws(() => parseScenario(bad), privateError);
  for (const invalid of [
    { privateKey: "privateValue" },
    ...[false, "", " ", "line\nbreak", "c".repeat(121)].map(check => ({ check })),
    ...[42, "", " ", /private/, "x".repeat(501)].map(contains => ({ contains })),
    ...[0, -1, 101, "1", null, NaN, Infinity].map(weight => ({ weight })),
  ]) assert.throws(() => parseScenario({ ...scenario, judge: [{ ...first, ...invalid }] }), privateError);
});

test("scores exact, case-sensitive substrings and returns only public labels and scores", async () => {
  const input = { ...scenario, judge: [{ ...first, weight: 1.5 }, second], minScore: 60 };
  const result = await evaluateScenario("setup", input, async () => "privateAnswer private.*Setup PRIVATEVERIFY", 1);
  assert.deepEqual(result, {
    passed: true, expected: "Scenario score ≥ 60%", observed: "60%", score: 60, attempts: [60],
    checks: [{ check: "Setup", passed: true }, { check: "Verify", passed: false }],
  });
  for (const answer of [" privateXYZSetup ", first.contains.trim()]) {
    const zero = await evaluateScenario("setup", { ...input, minScore: 0 }, async () => answer, 1);
    assert.equal(zero.score, 0);
    assert.equal(zero.passed, true);
  }
});

test("partial credit never rounds to 100, even for tiny weights", async () => {
  for (const weight of [0.001, Number.MIN_VALUE]) {
    const input = { ...scenario, judge: [first, { ...second, weight }] };
    const result = await evaluateScenario("setup", input, async () => first.contains, 1);
    assert.equal(result.score, 99);
    assert.equal(result.passed, false);
  }
});

test("uses the actual median attempt, preserving call order and stable ties", async () => {
  const both = first.contains + second.contains;
  const answers = [both, "neither", first.contains, second.contains, first.contains];
  for (const runs of [1, 3, 5]) {
    const calls = [];
    const result = await evaluateScenario("setup", scenario, async input => {
      const { id, prompt, attempt, signal } = input;
      assert.deepEqual(Object.keys(input).sort(), ["attempt", "id", "prompt", "signal"]);
      assert.equal(id, "setup");
      assert.equal(prompt, scenario.prompt);
      assert.ok(signal instanceof AbortSignal && !signal.aborted);
      calls.push(attempt);
      return answers[attempt - 1];
    }, runs);
    assert.deepEqual(calls, [1, 2, 3, 4, 5].slice(0, runs));
    assert.deepEqual(result.attempts, [100, 0, 50, 50, 50].slice(0, runs));
    assert.equal(result.score, runs === 1 ? 100 : 50);
    assert.deepEqual(result.checks, [
      { check: "Setup", passed: runs !== 5 }, { check: "Verify", passed: runs !== 3 },
    ]);
    assert.doesNotMatch(JSON.stringify(result), /private/i);
  }
});

test("preflights run counts and the scenario before calling the agent", async () => {
  let calls = 0;
  const agent = async () => { calls++; return "unexpected"; };
  for (const runs of [0, 2, 4, 6, 1.5, "1", NaN]) {
    await assert.rejects(evaluateScenario("setup", scenario, agent, runs), privateError);
  }
  await assert.rejects(evaluateScenario("setup", { ...scenario, judge: [] }, agent, 1), privateError);
  assert.equal(calls, 0);
});

test("invalid answers and agent errors interrupt the run without disclosing content", async () => {
  for (const answer of [null, { text: "privateAnswer" }, "", "   ", "x".repeat(65537)]) {
    await assert.rejects(evaluateScenario("setup", scenario, async () => answer, 1), privateError);
  }
  await assert.rejects(evaluateScenario("setup", scenario, () => { throw Error("privateError"); }, 1), privateError);
  let calls = 0;
  await assert.rejects(evaluateScenario("setup", scenario, async () => {
    if (++calls === 2) throw new Error("privateError");
    return first.contains;
  }, 5), privateError);
  assert.equal(calls, 2);
});

test("a stalled agent gets aborted and cannot hold the evaluator open", async t => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  let signal;
  const pending = evaluateScenario("setup", scenario, input => {
    signal = input.signal;
    return new Promise(() => {});
  }, 1);
  t.mock.timers.tick(30_000);
  await assert.rejects(pending, /timed out/);
  assert.equal(signal.aborted, true);
});
