import { getMigrations } from "better-auth/db/migration";
import { auth, database } from "../src/server/auth.ts";

const pool = database();
try {
  const { runMigrations } = await getMigrations(auth().options);
  await runMigrations();
  await pool.query(`
    CREATE UNIQUE INDEX IF NOT EXISTS trace_provider_identity
      ON account ("providerId", "accountId");
    CREATE UNIQUE INDEX IF NOT EXISTS trace_user_provider
      ON account ("userId", "providerId");
    CREATE TABLE IF NOT EXISTS project (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      user_id text NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
      github_repo_id bigint NOT NULL,
      label text NOT NULL,
      description text NOT NULL,
      repo text NOT NULL,
      created_at timestamptz NOT NULL DEFAULT now(),
      UNIQUE (user_id, github_repo_id)
    );
    ALTER TABLE project ADD COLUMN IF NOT EXISTS customized boolean NOT NULL DEFAULT false;
    ALTER TABLE project ADD COLUMN IF NOT EXISTS undo_until timestamptz(3);
    CREATE INDEX IF NOT EXISTS project_pending_deletion ON project (undo_until) WHERE undo_until IS NOT NULL;
    CREATE OR REPLACE VIEW active_project AS SELECT * FROM project WHERE undo_until IS NULL;
    -- Old rows represent individual tasks. Keep their IDs when adding the parent test.
    DO $$
    BEGIN
      IF EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid = to_regclass('project_test') AND attname = 'task') THEN
        ALTER TABLE project_test RENAME TO project_test_task;
        ALTER TABLE project_test_task RENAME CONSTRAINT project_test_pkey TO project_test_task_pkey;
        ALTER TABLE project_test_task
          ADD COLUMN IF NOT EXISTS kind text NOT NULL DEFAULT 'performance' CHECK (kind IN ('performance', 'codebase')),
          ADD COLUMN IF NOT EXISTS batch_index smallint NOT NULL DEFAULT 0;
      END IF;
    END $$;
    CREATE TABLE IF NOT EXISTS project_test (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      project_id uuid NOT NULL REFERENCES project(id) ON DELETE CASCADE,
      name text CHECK (char_length(name) BETWEEN 1 AND 120),
      created_at timestamptz NOT NULL DEFAULT now()
    );
    CREATE TABLE IF NOT EXISTS project_test_task (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      test_id uuid NOT NULL REFERENCES project_test(id) ON DELETE CASCADE,
      position smallint NOT NULL CHECK (position > 0),
      kind text NOT NULL CHECK (kind IN ('performance', 'codebase')),
      task text NOT NULL CHECK (char_length(task) BETWEEN 1 AND 2000),
      UNIQUE (test_id, position)
    );
    DO $$
    BEGIN
      IF EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid = 'project_test_task'::regclass AND attname = 'batch_index') THEN
        -- The old INSERT assigned one timestamp and consecutive positions per
        -- submission. Never merge standalone rows or ambiguous timestamp matches.
        ALTER TABLE project_test_task ADD COLUMN test_id uuid;
        WITH batches AS (
          SELECT project_id, created_at, (array_agg(id ORDER BY batch_index))[1] AS first_id
          FROM project_test_task WHERE batch_index > 0
          GROUP BY project_id, created_at
          HAVING min(batch_index) = 1 AND max(batch_index) = count(*) AND count(DISTINCT batch_index) = count(*)
        )
        UPDATE project_test_task t SET test_id = b.first_id
        FROM batches b
        WHERE t.batch_index > 0 AND t.project_id = b.project_id AND t.created_at = b.created_at;
        UPDATE project_test_task SET test_id = id, batch_index = 1 WHERE test_id IS NULL;
        INSERT INTO project_test (id, project_id, created_at)
          SELECT id, project_id, created_at FROM project_test_task WHERE id = test_id;
        ALTER TABLE project_test_task RENAME COLUMN batch_index TO position;
        ALTER TABLE project_test_task
          ALTER COLUMN test_id SET NOT NULL,
          ADD FOREIGN KEY (test_id) REFERENCES project_test(id) ON DELETE CASCADE,
          ALTER COLUMN position DROP DEFAULT,
          ADD CHECK (position > 0),
          ADD UNIQUE (test_id, position),
          ALTER COLUMN kind DROP DEFAULT,
          DROP COLUMN project_id,
          DROP COLUMN created_at;
      END IF;
    END $$;
    CREATE INDEX IF NOT EXISTS project_test_by_project
      ON project_test (project_id, created_at DESC);
    CREATE TABLE IF NOT EXISTS project_readiness_run (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      project_id uuid NOT NULL REFERENCES project(id) ON DELETE CASCADE,
      test_id uuid REFERENCES project_test(id) ON DELETE CASCADE,
      created_at timestamptz NOT NULL DEFAULT now(),
      report jsonb NOT NULL
    );
    CREATE INDEX IF NOT EXISTS readiness_by_project
      ON project_readiness_run (project_id, created_at DESC);
    CREATE INDEX IF NOT EXISTS readiness_by_test
      ON project_readiness_run (test_id, created_at DESC) WHERE test_id IS NOT NULL;
    CREATE TABLE IF NOT EXISTS project_ci (
      project_id uuid PRIMARY KEY REFERENCES project(id) ON DELETE CASCADE,
      account_id text NOT NULL REFERENCES account(id) ON DELETE CASCADE,
      enabled boolean NOT NULL DEFAULT false,
      workflow text NOT NULL,
      branches text[] NOT NULL
    );
    CREATE TABLE IF NOT EXISTS project_ci_delivery (
      project_id uuid NOT NULL REFERENCES project_ci(project_id) ON DELETE CASCADE,
      github_run text NOT NULL,
      attempt text NOT NULL,
      lease uuid NOT NULL UNIQUE DEFAULT gen_random_uuid(),
      started_at timestamptz NOT NULL DEFAULT now(),
      report_id uuid REFERENCES project_readiness_run(id) ON DELETE CASCADE,
      PRIMARY KEY (project_id, github_run, attempt)
    );
    -- Agent performance tasks run in a browser against the project's live site.
    ALTER TABLE project ADD COLUMN IF NOT EXISTS site_url text
      CHECK (site_url IS NULL OR char_length(site_url) <= 2048);
    -- One row per task per request; the runner claims queued rows with SKIP LOCKED.
    -- Task text and site URL are copied so later edits do not rewrite history.
    CREATE TABLE IF NOT EXISTS agent_run (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      batch_id uuid NOT NULL,
      project_id uuid NOT NULL REFERENCES project(id) ON DELETE CASCADE,
      test_id uuid REFERENCES project_test(id) ON DELETE SET NULL,
      position smallint NOT NULL CHECK (position > 0),
      task text NOT NULL CHECK (char_length(task) BETWEEN 1 AND 2000),
      site_url text NOT NULL,
      status text NOT NULL DEFAULT 'queued'
        CHECK (status IN ('queued', 'running', 'passed', 'failed', 'error')),
      attempts smallint NOT NULL DEFAULT 0,
      lease_until timestamptz,
      model text,
      steps jsonb NOT NULL DEFAULT '[]',
      answer text,
      error text,
      created_at timestamptz NOT NULL DEFAULT now(),
      started_at timestamptz,
      finished_at timestamptz,
      UNIQUE (batch_id, position)
    );
    CREATE INDEX IF NOT EXISTS agent_run_pending
      ON agent_run (created_at) WHERE status IN ('queued', 'running');
    CREATE INDEX IF NOT EXISTS agent_run_by_project
      ON agent_run (project_id, created_at DESC);
    CREATE TABLE IF NOT EXISTS suggestion_usage (
      user_id text PRIMARY KEY REFERENCES "user"(id) ON DELETE CASCADE,
      window_start timestamptz NOT NULL DEFAULT now(),
      requests integer NOT NULL DEFAULT 1
    );
    CREATE TABLE IF NOT EXISTS removed_example_project (
      user_id text NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
      project_id text NOT NULL,
      PRIMARY KEY (user_id, project_id)
    );
    ALTER TABLE removed_example_project ADD COLUMN IF NOT EXISTS undo_until timestamptz(3);
    CREATE INDEX IF NOT EXISTS example_pending_deletion ON removed_example_project (undo_until) WHERE undo_until IS NOT NULL;
    CREATE TABLE IF NOT EXISTS example_project_edit (
      user_id text NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
      project_id text NOT NULL,
      label text NOT NULL,
      description text NOT NULL,
      PRIMARY KEY (user_id, project_id)
    );
  `);
  console.log("TRACE accounts, sessions, projects and tests are up to date.");
} finally {
  await pool.end();
}
