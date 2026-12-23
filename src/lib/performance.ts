export type McpTool = {
  name: string;
  description: string;
  fingerprint: string;
};

export type McpSelection = {
  url: string;
  token: string;
  tools: string[];
};

export type PerformanceTask = {
  task: string;
  outcome: "completed" | "blocked" | "limit" | "error" | "timeout" | "quota";
  durationMs: number;
  calls: { tool: string; durationMs: number; ok: boolean }[];
};

export type PerformanceReport = {
  host: string;
  tasks: PerformanceTask[];
};

export const maxSelectedTools = 16;
