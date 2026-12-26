ALTER TABLE "projects"
  ADD COLUMN "trashed_at" TIMESTAMPTZ;

ALTER TABLE "branches"
  ADD COLUMN "archived_at" TIMESTAMPTZ;
