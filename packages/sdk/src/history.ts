import { parseArgs, stripVTControlCharacters } from "node:util";
import type { SuiteReport, TestResult } from "./core.js";
import {
  compareBaseline, listBaselines, listReports, loadBaseline, loadReport, setBaseline, type SavedReport,
} from "./reports.js";

function print(text: string) {
  console.log(stripVTControlCharacters(text));
}

function summary({ results, metrics }: SuiteReport) {
  const passed = results.filter(result => result.passed).length;
  return `${passed}/${results.length} passed · ${metrics.map(m => `${m.id} ${m.score}%`).join(" · ")}`;
}

function printResult(result: TestResult, verbose: boolean) {
  const location = result.path ? ` (${result.path}${result.line ? `:${result.line}` : ""})` : "";
  const score = result.score === undefined ? "" : ` · ${result.score}%`;
  print(`${result.passed ? "PASS" : "FAIL"} ${result.id}: ${result.name}${score}${location}`);
  if (verbose || !result.passed) {
    print(`  Expected: ${result.expected}\n  Observed: ${result.observed}`);
    if (!result.passed && result.expected === "instructions.agents") {
      print("  Add a nonempty AGENTS.md with the setup and test commands.");
    }
  }
  if (result.attempts && result.attempts.length > 1) print(`  Attempts: ${result.attempts.join("% · ")}%`);
  for (const check of result.checks ?? []) {
    if (verbose || !check.passed) print(`  ${check.passed ? "PASS" : "MISS"} ${check.check}`);
  }
}

export function printReport(report: SuiteReport | SavedReport, ref: string, verbose = false, filename = "trace.json") {
  print(`TRACE · ${ref} · ${filename}\n`);
  for (const result of report.results) printResult(result, verbose);
  print(`\n${summary(report)}`);
  if (verbose) {
    for (const metric of report.metrics) {
      for (const check of metric.checks) {
        print(`  ${metric.id}.${check.id}: ${check.path ?? "Not detected"}${check.line ? `:${check.line}` : ""}`);
      }
    }
  }
  if ("id" in report) {
    print(`Report ${report.id}${report.partial ? " (partial)" : ""}${report.agent ? ` · ${report.agent}` : ""}`);
    if (!report.passed) print(`Rerun failed checks: trace run --failed${filename === "trace.json" ? "" : ` --suite ${filename}`}`);
  }
}

export function printComparison({ regressions, improvements }: ReturnType<typeof compareBaseline>) {
  for (const item of regressions) print(`REGRESSION ${item}`);
  for (const item of improvements) print(`IMPROVED ${item}`);
  if (!regressions.length) print("No regressions.");
}

export async function reportsCommand(root: string, args: string[]) {
  const { values, positionals } = parseArgs({
    args, allowPositionals: true, options: { json: { type: "boolean" }, verbose: { type: "boolean" } },
  });
  if (positionals.length > 2) throw new Error("Usage: trace reports [latest|report-id] [test-id]");
  const [id, test] = positionals;
  if (!id) {
    const reports = await listReports(root);
    if (values.json) return console.log(JSON.stringify(reports));
    if (!reports.length) print("No reports yet. Run `trace run` to save one.");
    for (const report of reports) {
      print(`${report.id} · ${report.createdAt} · ${summary(report)}${report.partial ? " · partial" : ""}`);
    }
    return;
  }
  const report = await loadReport(root, id);
  if (!test) return values.json ? console.log(JSON.stringify(report)) : printReport(report, report.ref, values.verbose, report.suite);
  const result = report.results.find(item => item.id === test);
  if (!result) throw new Error(`No test named ${test} in report ${report.id}`);
  if (values.json) console.log(JSON.stringify(result));
  else printResult(result, true);
}

export async function baselineCommand(root: string, args: string[]) {
  const { values, positionals } = parseArgs({
    args, allowPositionals: true,
    options: { json: { type: "boolean" }, from: { type: "string" }, report: { type: "string" } },
  });
  const [action, name = "default"] = positionals;
  if (positionals.length > 2 || (values.from !== undefined && action !== "set") ||
      (values.report !== undefined && action !== "compare") || (action === "list" && positionals.length > 1)) {
    throw new Error("Invalid baseline arguments. See `trace --help`.");
  }
  switch (action) {
    case "list": {
      const names = await listBaselines(root);
      return console.log(values.json ? JSON.stringify(names) : names.join("\n") || "No baselines yet. Use `trace baseline set`.");
    }
    case "set": {
      const report = await loadReport(root, values.from);
      await setBaseline(root, report, name);
      return console.log(values.json ? JSON.stringify({ name, reportId: report.id }) : `Saved baseline ${name} from ${report.id}.`);
    }
    case "show": {
      const baseline = await loadBaseline(root, name);
      if (values.json) return console.log(JSON.stringify(baseline));
      print(`${name} · ${baseline.reportId}`);
      for (const result of baseline.results) {
        print(`${result.passed ? "PASS" : "FAIL"} ${result.id}${result.score === undefined ? "" : ` · ${result.score}%`}`);
      }
      for (const metric of baseline.metrics) print(`${metric.id} ${metric.score}% · ${metric.signals.join(", ") || "no signals"}`);
      return;
    }
    case "compare": {
      const report = await loadReport(root, values.report);
      const comparison = compareBaseline(report, await loadBaseline(root, name));
      if (values.json) console.log(JSON.stringify(comparison));
      else printComparison(comparison);
      if (comparison.regressions.length) process.exitCode = 1;
      return;
    }
    default:
      throw new Error("Usage: trace baseline set|list|show|compare [name]");
  }
}
