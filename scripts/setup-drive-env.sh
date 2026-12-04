#!/usr/bin/env bash
# 公司雲端（RES-043 GD-1）的三個環境變數，一次設到 Vercel Production 與本機 .env.local。
#
# 由 Owner 自己在終端機執行：密鑰在這裡輸入，不會顯示在畫面上，也不經過任何 AI 對話。
#
#   bash scripts/setup-drive-env.sh
#
# 會做的事：
#   1. 問用戶端 ID（看得到）與用戶端密鑰（看不到）
#   2. 產生一把新的 DRIVE_TOKEN_ENCRYPTION_KEY（32 bytes）
#   3. 寫進下面列出的每一個 .env.local（先移除同名的舊行）
#   4. 用 Vercel CLI 設到 self-ssot 的 Production（先刪同名的舊值）
#
# 注意：換了 DRIVE_TOKEN_ENCRYPTION_KEY，之前存的 Google 授權就解不開了，要重新到
# /api/drive/oauth/start 授權一次。第一次設定沒有這個問題。

set -euo pipefail

VERCEL_SCOPE="oliver-tais-projects"
VERCEL_PROJECT="self-ssot"
ENV_FILES=(
  "$HOME/Documents/github/self-stucture-v1/.env.local"
  "$HOME/Documents/github/self-stucture-v1-drive-vault/.env.local"
)

command -v vercel >/dev/null || { echo "找不到 vercel 指令"; exit 1; }
command -v openssl >/dev/null || { echo "找不到 openssl 指令"; exit 1; }

printf "Google OAuth 用戶端 ID（結尾是 .apps.googleusercontent.com）：\n> "
read -r CLIENT_ID
case "$CLIENT_ID" in
  *.apps.googleusercontent.com) ;;
  *) echo "看起來不是用戶端 ID，停止。"; exit 1 ;;
esac

printf "Google OAuth 用戶端密鑰（輸入時不會顯示）：\n> "
read -rs CLIENT_SECRET
echo
[ -n "$CLIENT_SECRET" ] || { echo "密鑰是空的，停止。"; exit 1; }

TOKEN_KEY="$(openssl rand -base64 32)"

# ── 本機 .env.local ───────────────────────────────────────────────────
for file in "${ENV_FILES[@]}"; do
  [ -f "$file" ] || { echo "略過（不存在）：$file"; continue; }
  tmp="$(mktemp)"
  grep -vE '^(GOOGLE_DRIVE_CLIENT_ID|GOOGLE_DRIVE_CLIENT_SECRET|DRIVE_TOKEN_ENCRYPTION_KEY)=' "$file" > "$tmp" || true
  {
    cat "$tmp"
    printf 'GOOGLE_DRIVE_CLIENT_ID=%s\n' "$CLIENT_ID"
    printf 'GOOGLE_DRIVE_CLIENT_SECRET=%s\n' "$CLIENT_SECRET"
    printf 'DRIVE_TOKEN_ENCRYPTION_KEY=%s\n' "$TOKEN_KEY"
  } > "$file"
  rm -f "$tmp"
  echo "已寫入：$file"
done

# ── Vercel Production ────────────────────────────────────────────────
# 在暫存資料夾裡執行、用 --project 指定專案，不在 repo 裡留下 .vercel/。
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
V=(--project "$VERCEL_PROJECT" --scope "$VERCEL_SCOPE")

set_vercel() {
  local name="$1" value="$2" kind="$3"
  ( cd "$work" && vercel env rm "$name" production --yes "${V[@]}" >/dev/null 2>&1 || true )
  ( cd "$work" && printf '%s' "$value" | vercel env add "$name" production "$kind" --yes "${V[@]}" >/dev/null )
  echo "Vercel Production 已設定：$name"
}

set_vercel GOOGLE_DRIVE_CLIENT_ID "$CLIENT_ID" --no-sensitive
set_vercel GOOGLE_DRIVE_CLIENT_SECRET "$CLIENT_SECRET" --sensitive
set_vercel DRIVE_TOKEN_ENCRYPTION_KEY "$TOKEN_KEY" --sensitive

unset CLIENT_SECRET TOKEN_KEY
echo
echo "完成。三個變數已設到 Vercel Production 與本機 .env.local（兩邊的加密金鑰相同）。"
echo "回到 Claude 說「設好了」，下一步是部署 GD-1。"
