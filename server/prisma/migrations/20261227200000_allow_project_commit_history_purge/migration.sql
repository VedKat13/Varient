ALTER TABLE "commits"
    DROP CONSTRAINT "commits_first_parent_id_fkey";

ALTER TABLE "commits"
    ADD CONSTRAINT "commits_first_parent_id_fkey"
    FOREIGN KEY ("first_parent_id") REFERENCES "commits"("id")
    ON DELETE NO ACTION ON UPDATE CASCADE
    DEFERRABLE INITIALLY DEFERRED;

ALTER TABLE "commits"
    DROP CONSTRAINT "commits_second_parent_id_fkey";

ALTER TABLE "commits"
    ADD CONSTRAINT "commits_second_parent_id_fkey"
    FOREIGN KEY ("second_parent_id") REFERENCES "commits"("id")
    ON DELETE NO ACTION ON UPDATE CASCADE
    DEFERRABLE INITIALLY DEFERRED;
