export const testKinds = ["performance", "codebase"] as const;
export type TestKind = (typeof testKinds)[number];
export type TestTask = { kind: TestKind; task: string };
export const maxTasksPerTab = 10;
export const maxTaskLength = 2000;

export function isTestKind(value: unknown): value is TestKind {
  return value === "performance" || value === "codebase";
}

export function parseTasks(input: unknown): TestTask[] | null {
  if (!Array.isArray(input) || !input.length || input.length > maxTasksPerTab * testKinds.length) return null;
  const tasks: TestTask[] = [];
  for (const entry of input) {
    if (!isTestKind(entry?.kind) || typeof entry.task !== "string") return null;
    const task = entry.task.trim();
    if (!task || task.length > maxTaskLength || task.includes("\0")) return null;
    tasks.push({ kind: entry.kind, task });
  }
  if (testKinds.some((kind) => tasks.filter((item) => item.kind === kind).length > maxTasksPerTab)) return null;
  return tasks;
}
