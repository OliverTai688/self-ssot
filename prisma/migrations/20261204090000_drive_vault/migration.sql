-- RES-043 GD-1：公司雲端連線、文件登記（OperatingAsset 擴充）與 R2 保險庫版本。
-- 全部 additive：只加可空欄位或有預設值的欄位、三張新表、索引與一個外鍵；不刪欄、不改型別。

-- AlterTable
ALTER TABLE "operating_assets" ADD COLUMN     "drive_file_id" TEXT,
ADD COLUMN     "drive_mime_type" TEXT,
ADD COLUMN     "drive_modified_at" TIMESTAMP(3),
ADD COLUMN     "drive_owner_email" TEXT,
ADD COLUMN     "drive_parent_id" TEXT,
ADD COLUMN     "drive_removed_at" TIMESTAMP(3),
ADD COLUMN     "drive_version" TEXT,
ADD COLUMN     "drive_web_view_link" TEXT,
ADD COLUMN     "name_source" TEXT NOT NULL DEFAULT 'original',
ADD COLUMN     "original_name" TEXT;

-- CreateTable
CREATE TABLE "operating_asset_versions" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "asset_id" UUID NOT NULL,
    "workspace_id" UUID NOT NULL,
    "seq" INTEGER NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'ok',
    "error_code" TEXT,
    "sha256" TEXT,
    "size_bytes" INTEGER,
    "bucket" TEXT,
    "object_key" TEXT,
    "content_type" TEXT,
    "exported_from" TEXT,
    "drive_version" TEXT,
    "drive_md5" TEXT,
    "drive_modified_at" TIMESTAMP(3),
    "name_at_capture" TEXT NOT NULL,
    "captured_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "operating_asset_versions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "drive_connections" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "workspace_id" UUID NOT NULL,
    "account_email" TEXT NOT NULL,
    "root_folder_id" TEXT NOT NULL,
    "encrypted_refresh_token" TEXT NOT NULL,
    "scope" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'active',
    "changes_page_token" TEXT,
    "pending_page_token" TEXT,
    "sync_lease_until" TIMESTAMP(3),
    "last_full_crawl_at" TIMESTAMP(3),
    "last_sync_at" TIMESTAMP(3),
    "last_sync_result" JSONB NOT NULL DEFAULT '{}',
    "last_error" TEXT,
    "connected_by_profile_id" UUID,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "drive_connections_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "drive_folders" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "workspace_id" UUID NOT NULL,
    "drive_folder_id" TEXT NOT NULL,
    "drive_parent_id" TEXT,
    "name" TEXT NOT NULL,
    "owner_email" TEXT,
    "web_view_link" TEXT,
    "drive_modified_at" TIMESTAMP(3),
    "removed_at" TIMESTAMP(3),
    "last_seen_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "drive_folders_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "operating_asset_versions_workspace_time_idx" ON "operating_asset_versions"("workspace_id", "captured_at");

-- CreateIndex
CREATE INDEX "operating_asset_versions_sha_idx" ON "operating_asset_versions"("workspace_id", "sha256");

-- CreateIndex
CREATE UNIQUE INDEX "operating_asset_versions_seq_unique" ON "operating_asset_versions"("asset_id", "seq");

-- CreateIndex
CREATE UNIQUE INDEX "drive_connections_workspace_id_key" ON "drive_connections"("workspace_id");

-- CreateIndex
CREATE INDEX "drive_folders_parent_idx" ON "drive_folders"("workspace_id", "drive_parent_id");

-- CreateIndex
CREATE UNIQUE INDEX "drive_folders_workspace_folder_unique" ON "drive_folders"("workspace_id", "drive_folder_id");

-- CreateIndex
CREATE UNIQUE INDEX "operating_assets_drive_file_id_key" ON "operating_assets"("drive_file_id");

-- CreateIndex
CREATE INDEX "operating_assets_drive_parent_idx" ON "operating_assets"("workspace_id", "drive_parent_id");

-- AddForeignKey
ALTER TABLE "operating_asset_versions" ADD CONSTRAINT "operating_asset_versions_asset_id_fkey" FOREIGN KEY ("asset_id") REFERENCES "operating_assets"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

