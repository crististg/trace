import { execFile } from "node:child_process";
import { constants, existsSync } from "node:fs";
import { lstat, open, opendir, realpath } from "node:fs/promises";
import { dirname, join } from "node:path";
import { promisify } from "node:util";
import type { Snapshot } from "./core.js";
import { maxBytes } from "./readiness.js";

const execute = promisify(execFile);
const maxEntries = 50_000;
type FileInfo = { size: number; oid?: string };

function safePath(path: string) {
  return !path.startsWith(".trace/reports/") && !/[\p{Cc}\\:\uFFFD]/u.test(path) &&
    path.split("/").every(part => part && part !== "." && part !== ".." && part.toLowerCase() !== ".git");
}

function inRepository(root: string) {
  for (let dir = root; ; dir = dirname(dir)) {
    if (existsSync(join(dir, ".git"))) return true;
    if (dirname(dir) === dir) return false;
  }
}

async function git(root: string, args: string[], maxBuffer = 16 * 1024 * 1024) {
  const { stdout } = await execute("git", ["--no-replace-objects", "-c", "core.fsmonitor=false", ...args], {
    cwd: root, encoding: "buffer", maxBuffer, timeout: 30_000,
    env: { ...process.env, GIT_NO_LAZY_FETCH: "1", GIT_TERMINAL_PROMPT: "0" },
  });
  return stdout;
}

function checkCount(count: number) {
  if (count > maxEntries) throw new Error(`Snapshot exceeds ${maxEntries} entries`);
}

async function listing(root: string, args: string[]) {
  const records = (await git(root, args)).toString("utf8").split("\0", maxEntries + 2);
  records.pop(); // Both Git commands terminate each entry with NUL.
  checkCount(records.length);
  return records;
}

async function committedFiles(root: string, ref: string) {
  if (!ref || /^-|[\s:\0]/.test(ref)) throw new Error("Invalid Git ref");
  const commit = (await git(root, ["rev-parse", "--verify", "--end-of-options", `${ref}^{commit}`])).toString().trim();
  const records = await listing(root, ["ls-tree", "-rlz", commit, "--", "."]);
  const entries = new Map<string, FileInfo>();
  for (const record of records) {
    // Exclude symlinks (120000) and submodules (160000). Keep the blob ID,
    // not a ref:path expression that could change between listing and reading.
    if (!record.startsWith("100")) continue;
    const match = /^100(?:644|755) blob ([0-9a-f]+) +(\d+)\t(.+)$/s.exec(record);
    if (!match) throw new Error("Could not resolve Git blob metadata");
    if (safePath(match[3])) entries.set(match[3], { size: Number(match[2]), oid: match[1] });
  }
  return { entries, revision: commit };
}

async function plainFiles(root: string) {
  const paths: string[] = [];
  const dirs = [""];
  let count = 0;
  while (dirs.length) {
    const dir = dirs.pop()!;
    for await (const entry of await opendir(join(root, dir))) {
      checkCount(++count);
      const path = dir ? `${dir}/${entry.name}` : entry.name;
      if (path === ".trace/reports" || !safePath(path)) continue;
      if (entry.isFile()) paths.push(path);
      if (entry.isDirectory() && entry.name !== "node_modules") dirs.push(path);
    }
  }
  return paths;
}

async function regularFile(root: string, path: string) {
  const absolute = join(root, path);
  try {
    // A tracked directory can have been replaced by a link in the worktree.
    if (await realpath(absolute) !== absolute) return null;
    const stat = await lstat(absolute);
    return stat.isFile() ? stat : null;
  } catch (error) {
    if (["ENOENT", "ENOTDIR", "ELOOP"].includes((error as NodeJS.ErrnoException).code ?? "")) return null;
    throw error;
  }
}

async function workingFiles(root: string) {
  const paths = inRepository(root)
    ? await listing(root, ["ls-files", "-z", "--cached", "--others", "--exclude-standard", "--", "."])
    : await plainFiles(root);
  const entries = new Map<string, FileInfo>();
  for (let i = 0; i < paths.length; i += 32) {
    await Promise.all(paths.slice(i, i + 32).map(async path => {
      if (!safePath(path)) return;
      const stat = await regularFile(root, path);
      if (stat) entries.set(path, { size: stat.size });
    }));
  }
  return entries;
}

async function readWorkingFile(root: string, path: string, size: number) {
  const stat = await regularFile(root, path);
  if (!stat || stat.size !== size) return null;
  const file = await open(join(root, path), constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    const current = await file.stat();
    if (!current.isFile() || current.dev !== stat.dev || current.ino !== stat.ino) return null;
    const bytes = Buffer.alloc(size + 1);
    const { bytesRead } = await file.read(bytes);
    return bytesRead === size ? bytes.toString("utf8", 0, size) : null;
  } finally {
    await file.close();
  }
}

/** List working files, or pin both the manifest and its inputs to one Git commit. */
export async function localSnapshot(root: string, ref?: string): Promise<Snapshot & { revision?: string }> {
  const directory = await realpath(root);
  const { entries, revision } = ref === undefined
    ? { entries: await workingFiles(directory), revision: undefined }
    : await committedFiles(directory, ref);
  return {
    revision,
    files: [...entries.keys()].sort().map(path => ({ path, size: entries.get(path)!.size })),
    async read({ path }) {
      const entry = entries.get(path);
      if (!entry || entry.size > maxBytes) return null;
      if (!entry.oid) return readWorkingFile(directory, path, entry.size);
      const bytes = await git(directory, ["cat-file", "blob", entry.oid], maxBytes);
      return bytes.toString("utf8");
    },
  };
}
