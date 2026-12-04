/**
 * 雲端檔案的機密等級規則（RES-043 §8.3，Owner Q-E 採納）。純函式。
 *
 * 等級由「從根到檔案的每一層資料夾名稱＋檔名」判斷，取最高的那一級。
 * 規則刻意寬：寧可把一份規格書誤標成內部，也不要把獎金確認單漏標成一般。
 * 人工改過的等級（sensitivitySource = human）由服務層保留，這裡不管。
 */

export type Sensitivity = "general" | "internal" | "confidential"

export const SENSITIVITY_RANK: Record<Sensitivity, number> = { general: 0, internal: 1, confidential: 2 }

type Rule = { level: Exclude<Sensitivity, "general">; pattern: RegExp; label: string }

const RULES: Rule[] = [
  // 機密：財務、獎金、股東、人事。`＄＄＄`（全形）是 Lily 那份財務試算表的檔名慣例，半形也一併認。
  { level: "confidential", pattern: /專案單|獎金|股東|財務|薪資|薪水|損益|帳務|勞健保|人事資料|[$＄]{3}/i, label: "財務／獎金／股東／人事" },
  // 內部：對外的商務文件與合作條件。
  { level: "internal", pattern: /報價|合約|契約|合作文件|MOU|NDA|簽署|回簽|onboarding|每月回顧|1:1|潛在合作|提案/i, label: "報價／合約／合作" },
]

export type SensitivityVerdict = { level: Sensitivity; reason: string }

export function classifySensitivity(input: { folderNames: string[]; fileName: string }): SensitivityVerdict {
  let best: SensitivityVerdict = { level: "general", reason: "沒有符合的規則" }
  const candidates: { kind: "資料夾" | "檔名"; name: string }[] = [
    ...input.folderNames.map((name) => ({ kind: "資料夾" as const, name })),
    { kind: "檔名" as const, name: input.fileName },
  ]
  for (const candidate of candidates) {
    for (const rule of RULES) {
      if (!rule.pattern.test(candidate.name)) continue
      if (SENSITIVITY_RANK[rule.level] > SENSITIVITY_RANK[best.level]) {
        best = { level: rule.level, reason: `${candidate.kind}「${candidate.name}」（${rule.label}）` }
      }
    }
  }
  return best
}
