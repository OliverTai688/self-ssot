-- 第 26 輪補缺 26k（Owner #86）：專案雲端資料夾的「財務類」標記。只新增一個可空欄位，既有列不動；可重跑。
--   finance_lock：NULL＝照資料夾名稱判斷（報價、合約、預算、請款、發票、收據、獎金、確認單、財務、帳務）；
--                 true／false＝負責人或帶領人在資料夾面板明確標記，蓋過名稱判斷。
--   財務類資料夾（含底下的子資料夾）裡的檔只給負責人、帶領人與「編輯」等級的參與者；「檢視」成員看不到（與 #84 同一條）。
--   同步（drive-sync）只更新名稱、上層與時間，不碰這一欄。
ALTER TABLE "drive_folders" ADD COLUMN IF NOT EXISTS "finance_lock" BOOLEAN;
