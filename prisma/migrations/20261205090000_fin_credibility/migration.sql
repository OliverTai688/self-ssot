-- RES-044 FIN 系列：月結異常、封帳快照、紙本寄件、401 勾稽、對外報告、交易稅額、產品線、信用檔案分類、發票表。
-- 全部 additive：只加可空欄位或有預設值的欄位、一張新表與索引；不刪欄、不改型別。
-- AlterTable
ALTER TABLE "operating_project_profiles" ADD COLUMN     "product_line" TEXT;

-- AlterTable
ALTER TABLE "operating_transactions" ADD COLUMN     "tax_amount" INTEGER;

-- AlterTable
ALTER TABLE "operating_periods" ADD COLUMN     "findings" JSONB NOT NULL DEFAULT '[]',
ADD COLUMN     "mailing" JSONB NOT NULL DEFAULT '{}',
ADD COLUMN     "reports" JSONB NOT NULL DEFAULT '[]',
ADD COLUMN     "snapshots" JSONB NOT NULL DEFAULT '[]',
ADD COLUMN     "vat" JSONB NOT NULL DEFAULT '{}';

-- AlterTable
ALTER TABLE "operating_assets" ADD COLUMN     "credit_category" TEXT;

-- CreateTable
CREATE TABLE "operating_invoices" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "workspace_id" UUID NOT NULL,
    "workbench_ref" TEXT,
    "direction" TEXT NOT NULL,
    "invoice_no" TEXT NOT NULL,
    "issued_on" DATE NOT NULL,
    "counterparty_tax_id" TEXT,
    "counterparty_name" TEXT,
    "detail" TEXT,
    "net_amount" INTEGER NOT NULL DEFAULT 0,
    "tax_amount" INTEGER NOT NULL DEFAULT 0,
    "total_amount" INTEGER NOT NULL DEFAULT 0,
    "tax_type" TEXT,
    "status" TEXT NOT NULL DEFAULT 'valid',
    "usage" TEXT,
    "matched_ref" TEXT,
    "source" TEXT NOT NULL DEFAULT 'simpany',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "operating_invoices_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "operating_invoices_workspace_issued_idx" ON "operating_invoices"("workspace_id", "issued_on");

-- CreateIndex
CREATE INDEX "operating_invoices_ref_idx" ON "operating_invoices"("workspace_id", "workbench_ref");

-- CreateIndex
CREATE UNIQUE INDEX "operating_invoices_workspace_dir_no_key" ON "operating_invoices"("workspace_id", "direction", "invoice_no");

