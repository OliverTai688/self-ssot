#!/usr/bin/env bash
# 資料庫還原演練（RES-043 §7.3）。由 Owner 每月自己執行一次：只有 Owner 有解密的私鑰。
#
#   bash scripts/restore-drill.sh            # 用最新一份備份
#   bash scripts/restore-drill.sh <R2 key>   # 指定某一份
#
# 會做的事：從 R2 下載最新的加密備份 → 比對 manifest 裡的 sha256 → 用私鑰解密 →
# 還原到本機臨時的 PostgreSQL 17 容器 → 數表與總筆數，和 manifest 對照 → 刪掉容器與暫存檔。
# 不碰正式資料庫。需要 Docker 在跑、age 已安裝（setup-db-backup.sh 會裝）。

set -euo pipefail

ENV_FILE="$HOME/Documents/github/self-stucture-v1/.env.local"
KEY_FILE="$HOME/.config/personal-os/db-backup-age-key.txt"
PGIMAGE="postgres:17"

[ -f "$KEY_FILE" ] || { echo "找不到私鑰 $KEY_FILE（從密碼管理器還原到這個位置）"; exit 1; }
command -v age >/dev/null || { echo "需要 age：brew install age"; exit 1; }
docker info >/dev/null 2>&1 || { echo "Docker 沒有在跑"; exit 1; }

read_env() { grep -E "^$1=" "$ENV_FILE" | tail -1 | cut -d= -f2- | sed -e 's/^"//' -e 's/"$//'; }
export AWS_ACCESS_KEY_ID="$(read_env R2_ACCESS_KEY_ID)"
export AWS_SECRET_ACCESS_KEY="$(read_env R2_SECRET_ACCESS_KEY)"
export AWS_DEFAULT_REGION=auto
BUCKET="$(read_env R2_BUCKET_NAME)"
ENDPOINT="https://$(read_env R2_ACCOUNT_ID).r2.cloudflarestorage.com"

work="$(mktemp -d)"
container="restore-drill-$$"
cleanup() { docker rm -f "$container" >/dev/null 2>&1 || true; rm -rf "$work"; }
trap cleanup EXIT

# 用 aws CLI 的容器，不要求本機安裝。
aws_() { docker run --rm -e AWS_ACCESS_KEY_ID -e AWS_SECRET_ACCESS_KEY -e AWS_DEFAULT_REGION -v "$work:/w" amazon/aws-cli "$@" --endpoint-url "$ENDPOINT"; }

if [ $# -ge 1 ]; then
  manifest_key="backup/db/manifest/$(basename "$1" .pgc.age).json"
else
  manifest_key="$(aws_ s3 ls "s3://$BUCKET/backup/db/manifest/" | awk '{print $4}' | sort | tail -1)"
  [ -n "$manifest_key" ] || { echo "R2 裡還沒有任何備份"; exit 1; }
  manifest_key="backup/db/manifest/$manifest_key"
fi
aws_ s3 cp "s3://$BUCKET/$manifest_key" /w/manifest.json --only-show-errors
key="$(sed -E 's/.*"key":"([^"]+)".*/\1/' "$work/manifest.json")"
want_sha="$(sed -E 's/.*"sha256":"([^"]+)".*/\1/' "$work/manifest.json")"
want_tables="$(sed -E 's/.*"tables":([0-9]+).*/\1/' "$work/manifest.json")"
want_rows="$(sed -E 's/.*"rows":([0-9]+).*/\1/' "$work/manifest.json")"
echo "備份：$key"

aws_ s3 cp "s3://$BUCKET/$key" /w/db.pgc.age --only-show-errors
got_sha="$(shasum -a 256 "$work/db.pgc.age" | cut -d' ' -f1)"
[ "$got_sha" = "$want_sha" ] || { echo "✗ sha256 不符"; exit 1; }
echo "✓ sha256 相符"

age -d -i "$KEY_FILE" -o "$work/db.pgc" "$work/db.pgc.age"
echo "✓ 解密成功"

docker run -d --name "$container" -e POSTGRES_PASSWORD=drill -v "$work:/w" "$PGIMAGE" >/dev/null
for _ in $(seq 1 30); do docker exec "$container" pg_isready -U postgres >/dev/null 2>&1 && break; sleep 1; done
psql_() { docker exec -i "$container" psql -U postgres -v ON_ERROR_STOP=1 -Atq; }
echo 'create extension if not exists btree_gist schema public; create schema if not exists extensions; create extension if not exists pgcrypto schema extensions; create extension if not exists "uuid-ossp" schema extensions;' | psql_
docker exec "$container" sh -c 'pg_restore -l /w/db.pgc | grep -v " SCHEMA - public " > /w/restore.list && pg_restore -U postgres -d postgres --no-owner --no-privileges --exit-on-error -L /w/restore.list /w/db.pgc'
q="select 'select sum(n) from (' || string_agg(format('select count(*) as n from public.%I', tablename), ' union all ') || ') x;' from pg_tables where schemaname = 'public'"
tables="$(echo "select count(*) from pg_tables where schemaname = 'public';" | psql_)"
rows="$(echo "$q" | psql_ | psql_)"
echo "還原後：$tables 張表、$rows 筆（備份時：$want_tables 張表、$want_rows 筆）"
if [ "$tables" = "$want_tables" ] && [ "$rows" = "$want_rows" ]; then
  echo "✓ 還原演練通過"
else
  echo "✗ 還原後的表數或筆數和備份時不同"
  exit 1
fi
