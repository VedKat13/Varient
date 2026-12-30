ALTER TABLE "documents"
  RENAME COLUMN "draft_content" TO "draft_content_hash";

ALTER TABLE "branches"
  RENAME COLUMN "draft_content" TO "draft_content_hash";

ALTER TABLE "commits"
  RENAME COLUMN "content" TO "content_hash";

ALTER TABLE "documents"
  ALTER COLUMN "draft_content_hash" TYPE CHAR(64),
  ALTER COLUMN "draft_content_hash" SET DEFAULT 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855';

ALTER TABLE "branches"
  ALTER COLUMN "draft_content_hash" TYPE CHAR(64),
  ALTER COLUMN "draft_content_hash" SET DEFAULT 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855';

ALTER TABLE "commits"
  ALTER COLUMN "content_hash" TYPE CHAR(64);
