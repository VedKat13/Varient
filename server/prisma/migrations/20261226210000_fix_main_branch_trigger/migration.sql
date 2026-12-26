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
        new_branch_id, NEW."id", 'main', NULL,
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

    UPDATE "branches"
    SET "head_commit_id" = new_commit_id
    WHERE "id" = new_branch_id;

    RETURN NEW;
END;
$$ LANGUAGE plpgsql;
