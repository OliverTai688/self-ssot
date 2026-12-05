-- RES-043 GD-4：雲端重組的每一步。純新增。
CREATE TABLE "drive_actions" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "workspace_id" UUID NOT NULL,
    "batch_id" TEXT NOT NULL,
    "seq" INTEGER NOT NULL,
    "kind" TEXT NOT NULL,
    "target_id" TEXT,
    "to_path" TEXT NOT NULL,
    "from_parent_id" TEXT,
    "to_parent_id" TEXT,
    "old_name" TEXT,
    "new_name" TEXT,
    "file_count" INTEGER NOT NULL DEFAULT 0,
    "status" TEXT NOT NULL DEFAULT 'planned',
    "check_note" TEXT,
    "error" TEXT,
    "checked_at" TIMESTAMP(3),
    "done_at" TIMESTAMP(3),
    "undone_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "drive_actions_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "drive_actions_batch_seq_unique" ON "drive_actions"("batch_id", "seq");
CREATE INDEX "drive_actions_workspace_batch_idx" ON "drive_actions"("workspace_id", "batch_id");
