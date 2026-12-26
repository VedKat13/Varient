ALTER TABLE "branches"
    DROP CONSTRAINT "branches_id_head_commit_id_fkey",
    ADD COLUMN "created_from_commit_id" UUID,
    ADD COLUMN "created_from_branch_id" UUID;

ALTER TABLE "branches"
    ADD CONSTRAINT "branches_head_commit_id_fkey"
    FOREIGN KEY ("head_commit_id") REFERENCES "commits"("id")
    ON DELETE NO ACTION ON UPDATE CASCADE;

ALTER TABLE "branches"
    ADD CONSTRAINT "branches_created_from_commit_id_fkey"
    FOREIGN KEY ("created_from_commit_id") REFERENCES "commits"("id")
    ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "branches"
    ADD CONSTRAINT "branches_created_from_branch_id_fkey"
    FOREIGN KEY ("created_from_branch_id") REFERENCES "branches"("id")
    ON DELETE SET NULL ON UPDATE CASCADE;

CREATE INDEX "branches_created_from_commit_id_idx"
    ON "branches"("created_from_commit_id");
CREATE INDEX "branches_created_from_branch_id_idx"
    ON "branches"("created_from_branch_id");

WITH first_branch_commits AS (
    SELECT DISTINCT ON ("branch_id")
        "branch_id",
        "first_parent_id"
    FROM "commits"
    ORDER BY "branch_id", "created_at", "id"
)
UPDATE "branches" AS branch
SET "created_from_commit_id" = first_branch_commits."first_parent_id",
    "created_from_branch_id" = parent_commit."branch_id"
FROM first_branch_commits
JOIN "commits" AS parent_commit
  ON parent_commit."id" = first_branch_commits."first_parent_id"
WHERE branch."id" = first_branch_commits."branch_id"
  AND branch."name" <> 'main'
  AND first_branch_commits."first_parent_id" IS NOT NULL;
