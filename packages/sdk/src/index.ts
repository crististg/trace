import { readSuite, runSuite, type McpRunner, type Suite } from "./core.js";
import { localSnapshot } from "./local.js";

export * from "./core.js";
export { localSnapshot };

export type RunOptions = {
  /** Repository root. Defaults to the current working directory. */
  root?: string;
  /** Pin the files and default trace.json to a Git revision instead of working edits. */
  ref?: string;
  /** Override trace.json with a typed suite. */
  suite?: Suite;
  /** Explicitly approved live runner. No network connection is made by default. */
  mcp?: McpRunner;
};

/** Run the project suite. Failed assertions return passed: false; execution errors throw. */
export async function run({ root = process.cwd(), ref, suite, mcp }: RunOptions = {}) {
  const snapshot = await localSnapshot(root, ref);
  return runSuite(suite ?? await readSuite(snapshot), snapshot, mcp);
}
