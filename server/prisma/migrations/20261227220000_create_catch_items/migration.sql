CREATE TABLE "catch_items" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "user_id" TEXT NOT NULL,
  "content" VARCHAR(10000) NOT NULL,
  "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "expires_at" TIMESTAMPTZ NOT NULL,
  CONSTRAINT "catch_items_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "catch_items_user_id_fkey"
    FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX "catch_items_user_id_expires_at_idx" ON "catch_items"("user_id", "expires_at");
CREATE INDEX "catch_items_expires_at_idx" ON "catch_items"("expires_at");

ALTER TABLE "catch_items" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE "catch_items" FROM PUBLIC, anon, authenticated;
