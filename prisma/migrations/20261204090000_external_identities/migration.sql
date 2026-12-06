-- 外部帳號連結（LINE／Telegram／Discord · RES-040 §5 · EXTID-001）。
--
-- 純新增一張表，不動既有資料，不需回填。登入流程在沒有任何一列時的行為與現在相同
-- （外部帳號一律不能登入），所以先套 migration、後開 Supabase provider 是安全的順序。
--
-- 回復：
--   DROP TABLE "external_identities";

-- CreateTable
CREATE TABLE "external_identities" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "profile_id" UUID NOT NULL,
    "provider" TEXT NOT NULL,
    "subject" TEXT NOT NULL,
    "auth_identity_id" UUID,
    "display_name" TEXT,
    "status" TEXT NOT NULL DEFAULT 'linked',
    "linked_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "unlinked_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "external_identities_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "external_identities_provider_subject_key" ON "external_identities"("provider", "subject");

-- CreateIndex
CREATE UNIQUE INDEX "external_identities_profile_provider_key" ON "external_identities"("profile_id", "provider");
