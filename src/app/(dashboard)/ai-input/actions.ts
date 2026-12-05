"use server";

import type { PersonalAiLocale } from "@/lib/ai/personal-ai/personal-ai";
import { requireUser } from "@/lib/services/auth.service";
import { askPersonalAi, type PersonalAiReply } from "@/lib/services/personal-ai.service";

/**
 * 個人區的 AI（AIINPUT-LEGACY-1）。這是使用者自己的個人 AI，與公司 AI 是不同的主體：
 * 讀不到公司資料、每人自己的月上限、只記用量不存內容（personal-ai.service.ts）。
 *
 * 錯誤不丟例外：正式環境的伺服器動作例外會被遮成通用訊息，畫面就只能猜。改成回傳原因，
 * 畫面照實顯示（不再偷偷改用假的回覆）。
 */
export async function getAIResponse(
  text: string,
  mode: string,
  history: Array<{ sender: string; type: string; content: string }>,
  locale: PersonalAiLocale = "zh-TW"
): Promise<PersonalAiReply> {
  const user = await requireUser();
  return askPersonalAi({ profileId: user.id, email: user.email }, { text, mode, history, locale });
}
