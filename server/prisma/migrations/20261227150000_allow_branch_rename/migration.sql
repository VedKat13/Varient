CREATE OR REPLACE FUNCTION "prevent_branch_identity_mutation"() RETURNS TRIGGER AS $$
BEGIN
    IF NEW."document_id" <> OLD."document_id" THEN
        RAISE EXCEPTION 'Branch document is immutable'
            USING ERRCODE = '55000';
    END IF;
    IF OLD."name" = 'main' AND NEW."name" <> OLD."name" THEN
        RAISE EXCEPTION 'The main branch cannot be renamed'
            USING ERRCODE = '55000';
    END IF;
    IF OLD."name" <> 'main' AND lower(NEW."name") = 'main' THEN
        RAISE EXCEPTION 'The main branch name is reserved'
            USING ERRCODE = '55000';
    END IF;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;
