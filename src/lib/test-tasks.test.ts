import { maxTaskLength, maxTasksPerTab, parseTasks } from "./test-tasks";

const performance = (task: string) => ({ kind: "performance" as const, task });
const codebase = (task: string) => ({ kind: "codebase" as const, task });

describe("parseTasks", () => {
  it("keeps a trimmed performance task and a codebase task", () => {
    expect(parseTasks([
      performance("  Find the checkout button  "),
      codebase("Read AGENTS.md"),
    ])).toEqual([
      { kind: "performance", task: "Find the checkout button" },
      { kind: "codebase", task: "Read AGENTS.md" },
    ]);
  });

  it("accepts the maximum number of tasks on each tab", () => {
    const tasks = [
      ...Array.from({ length: maxTasksPerTab }, (_, index) => performance(`Run ${index}`)),
      ...Array.from({ length: maxTasksPerTab }, (_, index) => codebase(`Read ${index}`)),
    ];
    expect(parseTasks(tasks)).toHaveLength(maxTasksPerTab * 2);
  });

  it.each([
    ["a missing list", null],
    ["an empty list", []],
    ["a non-array", { kind: "performance", task: "Find checkout" }],
    ["an unknown kind", [{ kind: "scan", task: "Find checkout" }]],
    ["a missing task string", [{ kind: "performance" }]],
    ["a blank task", [performance("   ")]],
    ["a task with a null byte", [performance("Find\0checkout")]],
    ["a task longer than the limit", [performance("a".repeat(maxTaskLength + 1))]],
    ["too many performance tasks", Array.from({ length: maxTasksPerTab + 1 }, (_, index) => performance(`Run ${index}`))],
    ["too many codebase tasks", Array.from({ length: maxTasksPerTab + 1 }, (_, index) => codebase(`Read ${index}`))],
  ])("rejects %s", (_label, input) => {
    expect(parseTasks(input)).toBeNull();
  });
});
