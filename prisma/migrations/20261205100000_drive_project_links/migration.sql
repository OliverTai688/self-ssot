-- RES-043 GD-2：專案 ↔ 雲端資料夾對應（只寫提案，Owner 確認才生效）與雲端檔案機密等級。
-- 全部 additive：一張新表、operating_assets 三個可空欄位、索引與一個外鍵。

-- AlterTable
ALTER TABLE "operating_assets" ADD COLUMN     "sensitivity" TEXT,
ADD COLUMN     "sensitivity_reason" TEXT,
ADD COLUMN     "sensitivity_source" TEXT;

-- CreateTable
CREATE TABLE "project_drive_links" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "workspace_id" UUID NOT NULL,
    "project_id" UUID NOT NULL,
    "drive_folder_id" TEXT NOT NULL,
    "role" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PROPOSED',
    "source" TEXT NOT NULL DEFAULT 'AUTO',
    "score" DOUBLE PRECISION,
    "reason" TEXT,
    "decided_by_profile_id" UUID,
    "decided_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "project_drive_links_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "project_drive_links_folder_idx" ON "project_drive_links"("workspace_id", "drive_folder_id");

-- CreateIndex
CREATE INDEX "project_drive_links_status_idx" ON "project_drive_links"("workspace_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "project_drive_links_project_folder_unique" ON "project_drive_links"("project_id", "drive_folder_id");

-- AddForeignKey
ALTER TABLE "project_drive_links" ADD CONSTRAINT "project_drive_links_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "projects"("id") ON DELETE CASCADE ON UPDATE CASCADE;

