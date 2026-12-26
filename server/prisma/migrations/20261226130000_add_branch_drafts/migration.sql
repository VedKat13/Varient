ALTER TABLE "branches"
    DROP CONSTRAINT "branches_id_head_commit_id_fkey";

ALTER TABLE "branches"
    ALTER COLUMN "head_commit_id" DROP NOT NULL,
    ADD COLUMN "draft_content" TEXT NOT NULL DEFAULT '',
    ADD COLUMN "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;

UPDATE "branches" b
SET "draft_content" = d."draft_content",
    "updated_at" = d."updated_at"
FROM "documents" d
WHERE d."id" = b."document_id" AND b."name" = 'main';

UPDATE "branches"
SET "draft_content" = c."content"
FROM "commits" c
WHERE c."id" = "branches"."head_commit_id"
  AND "branches"."name" <> 'main';

ALTER TABLE "branches"
    ADD CONSTRAINT "branches_id_head_commit_id_fkey"
    FOREIGN KEY ("id", "head_commit_id") REFERENCES "commits"("branch_id", "id")
    ON DELETE NO ACTION ON UPDATE CASCADE
    DEFERRABLE INITIALLY DEFERRED;

CREATE FUNCTION "prevent_branch_identity_mutation"() RETURNS TRIGGER AS $$
BEGIN
    IF NEW."document_id" <> OLD."document_id" OR NEW."name" <> OLD."name" THEN
        RAISE EXCEPTION 'Branch document and name are immutable'
            USING ERRCODE = '55000';
    END IF;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "branches_identity_immutable"
BEFORE UPDATE ON "branches"
FOR EACH ROW
EXECUTE FUNCTION "prevent_branch_identity_mutation"();

CREATE OR REPLACE FUNCTION "create_document_main_branch"() RETURNS TRIGGER AS $$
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

    INSERT INTO "branches" (
        "id", "document_id", "name", "head_commit_id",
        "draft_content", "updated_at", "created_at"
    )
    VALUES (
        new_branch_id, NEW."id", 'main', new_commit_id,
        NEW."draft_content", NEW."updated_at", NEW."created_at"
    );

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
