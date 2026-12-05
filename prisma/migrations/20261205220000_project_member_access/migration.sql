-- 專案參與者與權限（原型遷移清單 PROJ-03，Owner 2026-12-05）。
-- 新增可省略的欄位，預設空物件：既有專案維持原本推導的參與（帶領人、有自己負責的工作），行為不變。
ALTER TABLE "operating_project_profiles" ADD COLUMN "member_access" JSONB NOT NULL DEFAULT '{}';
