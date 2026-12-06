-- 確認層（RES-048 ART-1～4；PLN-077 第 15 輪 · Owner #9、#31）：只新增四張表與一個有預設值的欄位，不動既有資料。
-- 期款催款紀錄（F-22）：只追加的 JSON 陣列，既有列預設空陣列。
-- AlterTable
ALTER TABLE "operating_contract_terms" ADD COLUMN     "dunning" JSONB NOT NULL DEFAULT '[]';

-- CreateTable
CREATE TABLE "artifact_templates" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "workspace_id" UUID NOT NULL,
    "kind" TEXT NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "label" TEXT NOT NULL,
    "field_schema" JSONB NOT NULL DEFAULT '[]',
    "origin" TEXT NOT NULL DEFAULT 'system',
    "template_asset_id" UUID,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "artifact_templates_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "artifacts" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "workspace_id" UUID NOT NULL,
    "ref_code" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "template_id" UUID,
    "subject_type" TEXT NOT NULL DEFAULT 'project',
    "subject_ref" TEXT NOT NULL,
    "seat_key" TEXT,
    "period" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'draft',
    "version_seq" INTEGER NOT NULL DEFAULT 0,
    "file_name" TEXT,
    "file_sha256" TEXT,
    "file_bytes" INTEGER,
    "asset_id" UUID,
    "source_draft_id" UUID,
    "uploaded_by" TEXT,
    "uploaded_at" TIMESTAMP(3),
    "confirmed_version_seq" INTEGER,
    "confirmed_by" TEXT,
    "confirmed_at" TIMESTAMP(3),
    "self_reviewed" BOOLEAN NOT NULL DEFAULT false,
    "superseded_by_id" UUID,
    "void_reason" TEXT,
    "history" JSONB NOT NULL DEFAULT '[]',
    "created_by" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "artifacts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "artifact_extractions" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "artifact_id" UUID NOT NULL,
    "version_seq" INTEGER NOT NULL,
    "file_sha256" TEXT,
    "method" TEXT NOT NULL,
    "fields" JSONB NOT NULL DEFAULT '[]',
    "usage" JSONB NOT NULL DEFAULT '[]',
    "created_by" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "artifact_extractions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "confirmed_facts" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "workspace_id" UUID NOT NULL,
    "workbench_ref" TEXT,
    "subject_type" TEXT NOT NULL DEFAULT 'project',
    "subject_ref" TEXT NOT NULL,
    "seat_key" TEXT,
    "period" TEXT NOT NULL,
    "field" TEXT NOT NULL,
    "value" INTEGER NOT NULL,
    "unit" TEXT NOT NULL DEFAULT 'TWD',
    "source_kind" TEXT NOT NULL,
    "source_id" UUID,
    "version_seq" INTEGER,
    "extraction_id" UUID,
    "method" TEXT,
    "source_label" TEXT NOT NULL,
    "system_value_at_confirm" INTEGER,
    "confirmed_by" TEXT NOT NULL,
    "confirmed_by_profile" UUID NOT NULL,
    "confirmed_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "self_reviewed" BOOLEAN NOT NULL DEFAULT false,
    "note" TEXT,
    "superseded_at" TIMESTAMP(3),
    "superseded_by_id" UUID,
    "visibility" TEXT NOT NULL DEFAULT 'owner',

    CONSTRAINT "confirmed_facts_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "artifact_templates_kind_version_key" ON "artifact_templates"("workspace_id", "kind", "version");

-- CreateIndex
CREATE INDEX "artifacts_subject_idx" ON "artifacts"("workspace_id", "kind", "subject_ref", "period");

-- CreateIndex
CREATE INDEX "artifacts_source_draft_idx" ON "artifacts"("source_draft_id");

-- CreateIndex
CREATE UNIQUE INDEX "artifacts_ref_code_key" ON "artifacts"("workspace_id", "ref_code");

-- CreateIndex
CREATE UNIQUE INDEX "artifact_extractions_version_key" ON "artifact_extractions"("artifact_id", "version_seq");

-- CreateIndex
CREATE INDEX "confirmed_facts_lookup_idx" ON "confirmed_facts"("workspace_id", "field", "subject_ref", "period");

-- CreateIndex
CREATE INDEX "confirmed_facts_seat_idx" ON "confirmed_facts"("workspace_id", "seat_key");

-- AddForeignKey
ALTER TABLE "artifact_extractions" ADD CONSTRAINT "artifact_extractions_artifact_id_fkey" FOREIGN KEY ("artifact_id") REFERENCES "artifacts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

