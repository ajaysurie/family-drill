ALTER TABLE "Member" ADD COLUMN IF NOT EXISTS "optedOutBy" text;
ALTER TABLE "Member" ADD COLUMN IF NOT EXISTS "relationship" text;
ALTER TABLE "Attempt" ADD COLUMN IF NOT EXISTS "idempotencyKey" text;
CREATE UNIQUE INDEX IF NOT EXISTS "Attempt_idempotencyKey_key" ON "Attempt" ("idempotencyKey") WHERE "idempotencyKey" IS NOT NULL;
CREATE TABLE IF NOT EXISTS "HouseholdLog" ("id" text PRIMARY KEY, "householdId" text NOT NULL REFERENCES "HouseholdAgreement"("id") ON DELETE CASCADE, "kind" text NOT NULL, "memberId" text, "recipientHash" text, "createdAt" timestamp NOT NULL);
CREATE INDEX IF NOT EXISTS "HouseholdLog_household_kind_createdAt" ON "HouseholdLog" ("householdId", "kind", "createdAt");
ALTER TABLE "Member" ADD COLUMN IF NOT EXISTS "agreedAt" timestamp;
ALTER TABLE "Member" ADD COLUMN IF NOT EXISTS "agreedVia" text;
ALTER TABLE "Attempt" ADD COLUMN IF NOT EXISTS "createdVia" text;
