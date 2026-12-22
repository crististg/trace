import { readSuite, runSuite, type ExecutionOptions, type Suite } from "./core.js";
import { localSnapshot } from "./local.js";

export * from "./core.js";
export * from "./reports.js";
export { modelAgent, type ModelOptions } from "./model.js";
export { localSnapshot };

export type RunOptions = ExecutionOptions & {
  /** Repository root. Defaults to the current working directory. */
  root?: string;
  /** Pin the files and default trace.json to a Git revision instead of working edits. */
  ref?: string;
  /** Override trace.json with a typed suite or a trace.<name>.json file. */
  suite?: Suite | string;
};

/** Run the project suite. Failed assertions return passed: false; execution errors throw. */
export async function run({ root = process.cwd(), ref, suite, ...options }: RunOptions = {}) {
  const snapshot = await localSnapshot(root, ref);
  const definition = typeof suite === "string" || suite === undefined ? await readSuite(snapshot, suite) : suite;
  return runSuite(definition, snapshot, options);
}
