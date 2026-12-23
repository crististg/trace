import { database } from "./auth";

// Leave time for the redirect and the restore request around the eight-second toast.
const graceSeconds = 15;

export async function purgeExpiredProjects() {
  await database().query(`
    WITH expired_examples AS (
      UPDATE removed_example_project SET undo_until = NULL
      WHERE undo_until <= now() RETURNING user_id, project_id
    ), cleared AS (
      DELETE FROM example_project_edit e USING expired_examples x
      WHERE e.user_id = x.user_id AND e.project_id = x.project_id
    )
    DELETE FROM project WHERE undo_until <= now()
  `);
}

export async function removeProject(id: string, userId: string, name: string, exampleLabel?: string) {
  const result = await database().query<{ undo_until: Date }>(
    exampleLabel !== undefined
      ? `INSERT INTO removed_example_project (project_id, user_id, undo_until)
         SELECT $1, $2, now() + $4 * interval '1 second' WHERE $3 = COALESCE(
           (SELECT label FROM example_project_edit WHERE project_id = $1 AND user_id = $2), $5
         ) ON CONFLICT DO NOTHING RETURNING undo_until`
      : `UPDATE project SET undo_until = now() + $4 * interval '1 second'
         WHERE id = $1 AND user_id = $2 AND label = $3 AND undo_until IS NULL
         RETURNING undo_until`,
    [id, userId, name, graceSeconds, ...(exampleLabel === undefined ? [] : [exampleLabel])],
  );
  if (!result.rowCount) return null;
  // Workspace loads also sweep expired deletions if this process stops or freezes.
  setTimeout(() => {
    void purgeExpiredProjects().catch(() => console.error("Could not finalize project deletions."));
  }, (graceSeconds + 1) * 1000).unref();
  return result.rows[0].undo_until.toISOString();
}

export async function restoreProject(id: string, userId: string, until: Date, example: boolean) {
  // Match this deletion, not a later deletion of the same project in another tab.
  const result = await database().query(
    example
      ? `DELETE FROM removed_example_project WHERE project_id = $1 AND user_id = $2
         AND undo_until = $3 AND undo_until > now()`
      : `UPDATE project SET undo_until = NULL WHERE id = $1 AND user_id = $2
         AND undo_until = $3 AND undo_until > now()`,
    [id, userId, until],
  );
  return result.rowCount === 1;
}
