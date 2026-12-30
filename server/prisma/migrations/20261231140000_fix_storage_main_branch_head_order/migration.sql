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
        "id", "document_id", "name", "draft_content_hash", "head_commit_id", "created_at"
    )
    VALUES (
        new_branch_id, NEW."id", 'main', NEW."draft_content_hash", NULL, NEW."created_at"
    );

    INSERT INTO "commits" (
        "id", "branch_id", "content_hash", "hash", "message",
        "author_id", "author_name", "created_at"
    )
    VALUES (
        new_commit_id,
        new_branch_id,
        NEW."draft_content_hash",
        NEW."draft_content_hash",
        'Initial commit',
        document_author_id,
        document_author_name,
        NEW."updated_at"
    );

    UPDATE "branches"
    SET "head_commit_id" = new_commit_id
    WHERE "id" = new_branch_id;

    RETURN NEW;
END;
$$ LANGUAGE plpgsql;
