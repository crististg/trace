export const readinessCategories = ["mcp", "sitemap", "instructions"] as const;

export type ReadinessMetric = {
  id: typeof readinessCategories[number];
  score: number;
  checks: { id: string; path: string | null }[];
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
  branch: string;
  treeSha: string;
  files: number;
  inspected: number;
  skipped: number;
  metrics: ReadinessMetric[];
  // Earlier reports stored one uncategorized finding per action.
  actions?: ActionFinding[];
};

export type ReadinessRun = ReadinessReport & {
  id: string;
  createdAt: string;
  testId: string | null;
};
