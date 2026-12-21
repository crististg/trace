import type { GetServerSideProps } from "next";
import { fromNodeHeaders } from "better-auth/node";
import type { ReadinessRun } from "@/lib/readiness";
import type { TestTask } from "@/lib/test-tasks";
import { auth, database, providers } from "./auth";

export type SignInProps = { providers: typeof providers };
export type HistoryEntry = {
  id: string;
  testId: string | null;
  createdAt: string;
  name: string | null;
  tasks: TestTask[];
  readiness: ReadinessRun | null;
};
export type ProjectHistory = { entries: HistoryEntry[]; page: number; hasMore: boolean };
type RecentRun = { id: string; projectId: string; label: string; name: string | null; createdAt: string };
export type WorkspaceProps = {
  userName: string;
  sidebarOpen: boolean;
  removedExampleIds: string[];
  imports: { id: string; label: string; description: string; repo: string; runCount: number; history?: ProjectHistory; readiness: ReadinessRun | null }[];
  recentRuns: RecentRun[];
  github: { enabled: boolean; accountId: string | null; canDisconnect: boolean };
};

export const signInProps: GetServerSideProps<SignInProps> = async ({ req, res }) => {
  res.setHeader("Cache-Control", "private, no-store");
  const session = await auth().api.getSession({ headers: fromNodeHeaders(req.headers) });
  if (session) return { redirect: { destination: "/dashboard", permanent: false } };
  return { props: { providers } };
};

export const workspaceProps: GetServerSideProps<WorkspaceProps> = async ({ req, res, params, query }) => {
  res.setHeader("Cache-Control", "private, no-store");
  const headers = fromNodeHeaders(req.headers);
  const session = await auth().api.getSession({ headers });
  if (!session) return { redirect: { destination: "/sign-in", permanent: false } };

  const [projects, removedExamples, accounts, recent] = await Promise.all([
    database().query<WorkspaceProps["imports"][number]>(
      `SELECT p.id, label, description, repo,
              (SELECT count(*)::int FROM project_readiness_run WHERE project_id = p.id) AS "runCount",
              (SELECT report || jsonb_build_object('id', id, 'createdAt', created_at, 'testId', test_id)
               FROM project_readiness_run WHERE project_id = p.id
                 AND report #>> '{suite,defaultBranch}' IS DISTINCT FROM 'false'
               ORDER BY created_at DESC, id DESC LIMIT 1) AS readiness
       FROM project p WHERE user_id = $1 ORDER BY p.created_at`,
      [session.user.id],
    ),
    database().query<{ project_id: string }>(
      "SELECT project_id FROM removed_example_project WHERE user_id = $1",
      [session.user.id],
    ),
    auth().api.listUserAccounts({ headers }),
    database().query<RecentRun>(
      `SELECT r.id, p.id AS "projectId", p.label,
              CASE WHEN r.report ? 'suite' THEN 'trace.json' ELSE t.name END AS name, to_json(r.created_at) AS "createdAt"
       FROM project_readiness_run r JOIN project p ON p.id = r.project_id
       LEFT JOIN project_test t ON t.id = r.test_id AND t.project_id = p.id
       WHERE p.user_id = $1 ORDER BY r.created_at DESC, r.id DESC LIMIT 8`,
      [session.user.id],
    ),
  ]);
  const selected = projects.rows.find((project) => project.id === params?.id);
  if (selected) {
    const size = 10;
    let page = typeof query?.page === "string" && /^[1-9]\d{0,5}$/.test(query.page) ? Number(query.page) : 1;
    // Keep old saved-but-unrun tests accessible without duplicating tests that have runs.
    const events = `
      SELECT id, test_id, created_at, true AS ran FROM project_readiness_run WHERE project_id = $1
      UNION ALL
      SELECT t.id, t.id, t.created_at, false FROM project_test t
      WHERE t.project_id = $1 AND NOT EXISTS (
        SELECT 1 FROM project_readiness_run WHERE project_id = $1 AND test_id = t.id
      )`;
    // A bookmarked run can move to an older page as more tests run.
    if (typeof query?.run === "string" && query.run.length === 36) {
      const position = await database().query<{ page: number }>(
        `SELECT 1 + (count(*) / $3)::int AS page
         FROM (${events}) e JOIN project_readiness_run target ON target.project_id = $1 AND target.id::text = $2
         WHERE (e.created_at, e.id) > (target.created_at, target.id)`,
        [selected.id, query.run, size],
      );
      page = position.rows[0].page;
    }
    const history = await database().query<HistoryEntry>(
      `WITH events AS (${events} ORDER BY created_at DESC, id DESC LIMIT $2 OFFSET $3)
       SELECT e.id, e.test_id AS "testId", to_json(e.created_at) AS "createdAt",
              CASE WHEN r.report ? 'suite' THEN 'trace.json' ELSE t.name END AS name,
              r.report || jsonb_build_object('id', r.id, 'createdAt', r.created_at, 'testId', r.test_id) AS readiness,
              COALESCE((SELECT jsonb_agg(jsonb_build_object('kind', kind, 'task', task) ORDER BY position)
                        FROM project_test_task WHERE test_id = t.id), '[]') AS tasks
       FROM events e LEFT JOIN project_test t ON t.id = e.test_id AND t.project_id = $1
       LEFT JOIN project_readiness_run r ON e.ran AND r.id = e.id AND r.project_id = $1
       ORDER BY e.created_at DESC, e.id DESC`,
      [selected.id, size + 1, (page - 1) * size],
    );
    selected.history = { entries: history.rows.slice(0, size), page, hasMore: history.rows.length > size };
  }
  const github = accounts.find((account) => account.providerId === "github");
  return {
    props: {
      userName: session.user.name.trim() || session.user.email,
      sidebarOpen: req.cookies?.sidebar_state !== "false",
      removedExampleIds: removedExamples.rows.map((row) => row.project_id),
      imports: projects.rows,
      recentRuns: recent.rows,
      github: {
        enabled: providers.github,
        accountId: github?.id ?? null,
        canDisconnect: Boolean(github && accounts.length > 1),
      },
    },
  };
};
