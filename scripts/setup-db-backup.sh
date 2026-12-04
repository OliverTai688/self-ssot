#!/usr/bin/env bash
# 資料庫每日備份（RES-043 GD-6a）的一次性設定。由 Owner 自己在終端機執行。
#
#   bash scripts/setup-db-backup.sh
#
# 會做的事：
#   1. 沒有 age 就用 Homebrew 裝
#   2. 產生（或沿用）一組 age 金鑰：私鑰留在這台電腦 ~/.config/personal-os/db-backup-age-key.txt，
#      公鑰設成 GitHub variable BACKUP_AGE_RECIPIENT。備份只能用這把私鑰解開。
#   3. 從 .env.local 讀出資料庫連線字串與 R2 金鑰，設成 GitHub secrets（值不會顯示在畫面上）
#
# **私鑰請另外存一份到密碼管理器**：這台電腦壞掉、私鑰又沒有備份，所有資料庫備份都解不開。

set -euo pipefail

REPO="OliverTai688/self-ssot"
ENV_FILE="$HOME/Documents/github/self-stucture-v1/.env.local"
KEY_DIR="$HOME/.config/personal-os"
KEY_FILE="$KEY_DIR/db-backup-age-key.txt"

command -v gh >/dev/null || { echo "找不到 gh 指令"; exit 1; }
[ -f "$ENV_FILE" ] || { echo "找不到 $ENV_FILE"; exit 1; }

if ! command -v age >/dev/null || ! command -v age-keygen >/dev/null; then
  echo "安裝 age（Homebrew）…"
  brew install age
fi

mkdir -p "$KEY_DIR"
chmod 700 "$KEY_DIR"
if [ -f "$KEY_FILE" ]; then
  echo "沿用既有金鑰：$KEY_FILE"
else
  age-keygen -o "$KEY_FILE" 2>/dev/null
  chmod 600 "$KEY_FILE"
  echo "已產生新金鑰：$KEY_FILE"
fi
PUBLIC_KEY="$(age-keygen -y "$KEY_FILE")"

# 從 .env.local 讀一個值（不印出來）。
read_env() {
  local name="$1"
  grep -E "^${name}=" "$ENV_FILE" | tail -1 | cut -d= -f2- | sed -e 's/^"//' -e 's/"$//'
}

DB_URL="$(read_env DIRECT_DATABASE_URL)"
[ -n "$DB_URL" ] || DB_URL="$(read_env DIRECT_URL)"
[ -n "$DB_URL" ] || DB_URL="$(read_env DATABASE_URL)"
[ -n "$DB_URL" ] || { echo ".env.local 裡沒有資料庫連線字串"; exit 1; }

set_secret() {
  local name="$1" value="$2"
  [ -n "$value" ] || { echo ".env.local 裡沒有 $name"; exit 1; }
  printf '%s' "$value" | gh secret set "$name" --repo "$REPO" >/dev/null
  echo "GitHub secret 已設定：$name"
}

set_secret BACKUP_DATABASE_URL "$DB_URL"
set_secret R2_ACCOUNT_ID "$(read_env R2_ACCOUNT_ID)"
set_secret R2_ACCESS_KEY_ID "$(read_env R2_ACCESS_KEY_ID)"
set_secret R2_SECRET_ACCESS_KEY "$(read_env R2_SECRET_ACCESS_KEY)"
set_secret R2_BUCKET_NAME "$(read_env R2_BUCKET_NAME)"
gh variable set BACKUP_AGE_RECIPIENT --repo "$REPO" --body "$PUBLIC_KEY" >/dev/null
echo "GitHub variable 已設定：BACKUP_AGE_RECIPIENT（公鑰，不是秘密）"

unset DB_URL
echo
echo "完成。請把 $KEY_FILE 的內容另存一份到密碼管理器。"
echo "回到 Claude 說「設好了」，我會手動觸發第一次備份。"
