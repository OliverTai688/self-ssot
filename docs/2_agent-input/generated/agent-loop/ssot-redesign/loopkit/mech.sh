#!/bin/zsh
export npm_config_verify_deps_before_run=false
# 用法: mech.sh <worktree> <label> [db名稱，預設 ssot_fix]
# 機械檢查一次跑完，只印摘要；完整記錄在 scratchpad/mech/<label>/。
WT=$1; L=$2; DB=${3:-ssot_fix}
OUT=/private/tmp/claude-501/-Users-pzps0964713-Documents-github-self-stucture-v1/50610380-7763-4877-b7af-6a73f202bca0/scratchpad/mech/$L
mkdir -p $OUT; cd $WT || exit 2
R=src/components/yuanzhan/v5
# base 檢查：必須已接上最新 origin/main；新 migration 時間戳必須大於 main 上最大的
git fetch -q origin 2>/dev/null
if git merge-base --is-ancestor origin/main HEAD; then base=yes; else base="NO（HEAD 沒有包含最新 origin/main，先 git pull --rebase origin main）"; fi
mainmax=$(git ls-tree --name-only origin/main prisma/migrations/ | grep -oE '[0-9]{14}' | sort | tail -1)
newmig=$( (git diff --name-only --diff-filter=A origin/main -- prisma/migrations; git ls-files --others --exclude-standard prisma/migrations) | grep -oE '[0-9]{14}' | sort -u)
migok=yes; for m in $newmig; do [ "$m" -le "$mainmax" ] && migok="NO（新 migration $m 不大於 main 的 $mainmax，請改名）"; done
pnpm exec prisma generate > $OUT/prisma-generate.log 2>&1 || { echo "prisma generate 失敗"; tail -5 $OUT/prisma-generate.log; }
b=$(md5 -q $R/runtime.js $R/styles.ts | tr '\n' ' ')
node scripts/generate-yuanzhan-v5.mjs > $OUT/generate.log 2>&1; g=$?
a=$(md5 -q $R/runtime.js $R/styles.ts | tr '\n' ' ')
[ "$b" = "$a" ] && repro=yes || repro="NO（重新產生後 runtime/styles 變了：有手改或忘了重產）"
pnpm exec tsc --noEmit --pretty false > $OUT/tsc.log 2>&1; t=$?
python3 /private/tmp/claude-501/-Users-pzps0964713-Documents-github-self-stucture-v1/50610380-7763-4877-b7af-6a73f202bca0/scratchpad/loopkit/ops-all.py $WT $OUT/ops > $OUT/ops.log 2>&1; tail -1 $OUT/ops.log | grep -q "OPS: PASS"; o=$?
if [ -n "$MECH_SKIP_BUILD" ]; then echo "（MECH_SKIP_BUILD：本機 build 跳過，改由 Vercel 預覽 build）" > $OUT/build.log; bd=0
else
  # build 錯開：同時只讓一條線 build（mkdir 鎖）
  LOCK=/private/tmp/claude-501/mech-build.lock; n=0
  until mkdir $LOCK 2>/dev/null; do sleep 5; n=$((n+5)); [ $n -gt 1200 ] && break; done
  pnpm build > $OUT/build.log 2>&1; bd=$?
  rmdir $LOCK 2>/dev/null
fi
schema=$(git diff --name-only origin/main -- prisma | head -1); git ls-files --others --exclude-standard prisma | head -1 | grep -q . && schema=yes
db="跳過（沒改 schema）"
if [ -n "$schema" ]; then
  pnpm db:validate > $OUT/db.log 2>&1 && \
  DATABASE_URL=postgresql://postgres@127.0.0.1:5546/$DB DIRECT_URL=postgresql://postgres@127.0.0.1:5546/$DB npx prisma migrate deploy >> $OUT/db.log 2>&1 && \
  OPERATING_PROOF_DATABASE_URL=postgresql://postgres@127.0.0.1:5546/$DB PERSONAL_OS_OPERATING_PROOF_ALLOW_WRITES=1 PERSONAL_OS_OPERATING_PROOF_CONFIRM=I_UNDERSTAND_THIS_WRITES_TEST_DATA npm run -s ops:roundtrip >> $OUT/db.log 2>&1
  [ $? = 0 ] && db="通過（validate＋migrate＋roundtrip，DB=$DB）" || db="失敗（見 $OUT/db.log 尾段）"
fi
echo "== 機械檢查 $L ($WT)"
echo "base: $base；migration 時間戳: $migok"
echo "generate: exit $g；可重現: $repro"
echo "tsc: exit $t"; [ $t != 0 ] && head -15 $OUT/tsc.log
echo "ops:check（逐支）: exit $o"; grep -E "^(FAIL|WARN)" $OUT/ops.log | head -12; tail -2 $OUT/ops.log
echo "build: exit $bd"; [ $bd != 0 ] && tail -20 $OUT/build.log
echo "schema/DB: $db"; [ -n "$schema" ] && tail -4 $OUT/db.log
echo "完整記錄: $OUT"
[ $g = 0 -a $t = 0 -a $o = 0 -a $bd = 0 ] && [ "$repro" = yes ] && [ "$base" = yes ] && [ "$migok" = yes ] && [[ "$db" != 失敗* ]] && echo "MECH: PASS" || echo "MECH: FAIL"
