-- Keep mutable editor content on documents, separate from immutable commit snapshots.
CREATE EXTENSION IF NOT EXISTS pgcrypto;

ALTER TABLE "documents" RENAME COLUMN "content" TO "draft_content";

CREATE TABLE "branches" (
    "id" UUID NOT NULL,
    "document_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "head_commit_id" UUID NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "branches_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "commits" (
    "id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "content" TEXT NOT NULL,
    "hash" CHAR(64) NOT NULL,
    "message" TEXT NOT NULL,
    "author_id" TEXT NOT NULL,
    "author_name" TEXT NOT NULL,
    "first_parent_id" UUID,
    "second_parent_id" UUID,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "commits_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "commits_hash_format_check" CHECK ("hash" ~ '^[0-9a-f]{64}$'),
    CONSTRAINT "commits_parent_check" CHECK (
        "id" IS DISTINCT FROM "first_parent_id"
        AND "id" IS DISTINCT FROM "second_parent_id"
        AND (
            "second_parent_id" IS NULL
            OR ("first_parent_id" IS NOT NULL AND "first_parent_id" <> "second_parent_id")
        )
    )
);

CREATE UNIQUE INDEX "branches_document_id_name_key" ON "branches"("document_id", "name");
CREATE INDEX "branches_document_id_idx" ON "branches"("document_id");
CREATE UNIQUE INDEX "commits_branch_id_id_key" ON "commits"("branch_id", "id");
CREATE INDEX "commits_branch_id_created_at_idx" ON "commits"("branch_id", "created_at" DESC);
CREATE INDEX "commits_first_parent_id_idx" ON "commits"("first_parent_id");
CREATE INDEX "commits_second_parent_id_idx" ON "commits"("second_parent_id");

-- Backfill every existing document with a main branch and an initial full snapshot.
CREATE TEMPORARY TABLE "_document_branch_backfill" AS
SELECT
    d."id" AS "document_id",
    d."draft_content",
    d."created_at",
    d."updated_at",
    p."owner_id" AS "author_id",
    u."name" AS "author_name",
    gen_random_uuid() AS "branch_id",
    gen_random_uuid() AS "commit_id"
FROM "documents" d
JOIN "projects" p ON p."id" = d."project_id"
JOIN "users" u ON u."id" = p."owner_id";

INSERT INTO "branches" ("id", "document_id", "name", "head_commit_id", "created_at")
SELECT "branch_id", "document_id", 'main', "commit_id", "created_at"
FROM "_document_branch_backfill";

INSERT INTO "commits" (
    "id", "branch_id", "content", "hash", "message",
    "author_id", "author_name", "created_at"
)
SELECT
    "commit_id",
    "branch_id",
    "draft_content",
    encode(digest(convert_to("draft_content", 'UTF8'), 'sha256'), 'hex'),
    'Initial commit',
    "author_id",
    "author_name",
    "updated_at"
FROM "_document_branch_backfill";

DROP TABLE "_document_branch_backfill";

ALTER TABLE "branches"
    ADD CONSTRAINT "branches_document_id_fkey"
    FOREIGN KEY ("document_id") REFERENCES "documents"("id")
    ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "commits"
    ADD CONSTRAINT "commits_branch_id_fkey"
    FOREIGN KEY ("branch_id") REFERENCES "branches"("id")
    ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "commits"
    ADD CONSTRAINT "commits_first_parent_id_fkey"
    FOREIGN KEY ("first_parent_id") REFERENCES "commits"("id")
    ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "commits"
    ADD CONSTRAINT "commits_second_parent_id_fkey"
    FOREIGN KEY ("second_parent_id") REFERENCES "commits"("id")
    ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "branches"
    ADD CONSTRAINT "branches_id_head_commit_id_fkey"
    FOREIGN KEY ("id", "head_commit_id") REFERENCES "commits"("branch_id", "id")
    ON DELETE NO ACTION ON UPDATE CASCADE
    DEFERRABLE INITIALLY DEFERRED;

CREATE FUNCTION "create_document_main_branch"() RETURNS TRIGGER AS $$
DECLARE
    new_branch_id UUID := gen_random_uuid();
    new_commit_id UUID := gen_random_uuid();
    document_author_id TEXT;
    document_author_name TEXT;
BEGIN
    SELECT p."owner_id", u."name"
    INTO document_author_id, document_author_name
    FROM "projects" p
    JOIN "users" u ON u."id" = p."owner_id"
    WHERE p."id" = NEW."project_id";

    INSERT INTO "branches" ("id", "document_id", "name", "head_commit_id", "created_at")
    VALUES (new_branch_id, NEW."id", 'main', new_commit_id, NEW."created_at");

    INSERT INTO "commits" (
        "id", "branch_id", "content", "hash", "message",
        "author_id", "author_name", "created_at"
    )
    VALUES (
        new_commit_id,
        new_branch_id,
        NEW."draft_content",
        encode(digest(convert_to(NEW."draft_content", 'UTF8'), 'sha256'), 'hex'),
        'Initial commit',
        document_author_id,
        document_author_name,
        NEW."updated_at"
    );

    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "documents_create_main_branch"
AFTER INSERT ON "documents"
FOR EACH ROW
EXECUTE FUNCTION "create_document_main_branch"();

CREATE FUNCTION "prevent_commit_mutation"() RETURNS TRIGGER AS $$
BEGIN
    RAISE EXCEPTION 'Commit snapshots are immutable'
        USING ERRCODE = '55000';
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "commits_immutable"
BEFORE UPDATE ON "commits"
FOR EACH ROW
EXECUTE FUNCTION "prevent_commit_mutation"();
