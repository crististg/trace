import type { PerformanceReport } from "./performance";
import type { TestResult } from "agentexperience/core";

export const readinessCategories = ["mcp", "sitemap", "instructions"] as const;

export type ReadinessMetric = {
  id: typeof readinessCategories[number];
  score: number;
  checks: { id: string; path: string | null; line?: number }[];
  actions?: ActionFinding[];
};

export const actionVerdicts = ["supported", "partial", "blocked", "unknown", "not_applicable"] as const;

export type ActionFinding = {
  task: string;
  verdict: typeof actionVerdicts[number];
  finding: string;
  nextStep: string;
  evidence: { path: string; start: number; end: number }[];
};

export type ReadinessReport = {
  repository?: string;
  commitSha?: string;
  branch: string;
  treeSha: string;
  files: number;
  inspected: number;
  skipped: number;
  metrics: ReadinessMetric[];
  suite?: {
    passed: boolean;
    results: TestResult[];
    version: number;
    hash: string;
    evaluator: string;
    source: "dashboard" | "github";
    workflowUrl?: string;
    defaultBranch: boolean;
  };
  performance?: PerformanceReport;
  // Earlier reports stored one uncategorized finding per action.
  actions?: ActionFinding[];
};

export type ReadinessRun = ReadinessReport & {
  id: string;
  createdAt: string;
  testId: string | null;
};
