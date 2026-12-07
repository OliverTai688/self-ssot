-- 個人 AI 的對話改存伺服器（新版介面 A-15，PLN-077 第 35 輪 · Owner #27、#61）。只新增兩張表，不動既有表。
-- 只有本人讀得到（服務層每一個查詢都帶 profile_id＝登入者）；刪除是軟刪除（deleted_at），30 天內本人可還原。

-- CreateTable
CREATE TABLE "personal_ai_conversations" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "profile_id" UUID NOT NULL,
    "title" TEXT NOT NULL DEFAULT '新對話',
    "title_auto" BOOLEAN NOT NULL DEFAULT true,
    "pinned_at" TIMESTAMP(3),
    "last_message_at" TIMESTAMP(3),
    "import_ref" TEXT,
    "deleted_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "personal_ai_conversations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "personal_ai_messages" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "conversation_id" UUID NOT NULL,
    "seq" INTEGER NOT NULL,
    "role" TEXT NOT NULL,
    "text" TEXT NOT NULL DEFAULT '',
    "status" TEXT NOT NULL DEFAULT 'done',
    "error" TEXT,
    "demo" BOOLEAN NOT NULL DEFAULT false,
    "model" TEXT,
    "run_id" UUID,
    "memory_ids" JSONB NOT NULL DEFAULT '[]',
    "steps" JSONB NOT NULL DEFAULT '[]',
    "sources" JSONB NOT NULL DEFAULT '[]',
    "attachments" JSONB NOT NULL DEFAULT '[]',
    "imported" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "personal_ai_messages_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "personal_ai_conversations_profile_idx" ON "personal_ai_conversations"("profile_id", "last_message_at");

-- CreateIndex
CREATE UNIQUE INDEX "personal_ai_conversations_import_key" ON "personal_ai_conversations"("profile_id", "import_ref");

-- CreateIndex
CREATE UNIQUE INDEX "personal_ai_messages_seq_key" ON "personal_ai_messages"("conversation_id", "seq");

-- AddForeignKey
ALTER TABLE "personal_ai_messages" ADD CONSTRAINT "personal_ai_messages_conversation_id_fkey" FOREIGN KEY ("conversation_id") REFERENCES "personal_ai_conversations"("id") ON DELETE CASCADE ON UPDATE CASCADE;
