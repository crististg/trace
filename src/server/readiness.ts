import { scanReadiness, IncompleteScanError } from "agentexperience/core";
import type { ReadinessReport } from "@/lib/readiness";
import { actionFiles, reviewActions, type ActionReview } from "./readiness-actions";
import { repositorySnapshot } from "./repository";

export { IncompleteScanError as IncompleteTreeError };

export async function analyzeReadiness(repoId: string, token: string, review?: ActionReview): Promise<ReadinessReport | null> {
  const snapshot = await repositorySnapshot(repoId, token, "default");
  if (!snapshot) return null;
  const { repository, commitSha, files, branch, treeSha } = snapshot;
  const { metrics, inspected, skipped, evidence } = await scanReadiness(snapshot,
    review ? (remaining) => actionFiles(remaining, review.tasks) : undefined);
  const actions = review ? await reviewActions(review, evidence) : null;
  return {
    repository, commitSha, branch, treeSha, files: files.length, inspected, skipped,
    metrics: metrics.map((metric) => actions ? { ...metric, actions: actions[metric.id] } : metric),
  };
}
