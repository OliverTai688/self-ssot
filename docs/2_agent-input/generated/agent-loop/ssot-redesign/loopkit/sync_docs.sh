#!/bin/zsh
# 用法: sync_docs.sh <worktree>　把 loop 的共用文件正本（scratchpad）放進要推的 worktree。
S=/private/tmp/claude-501/-Users-pzps0964713-Documents-github-self-stucture-v1/50610380-7763-4877-b7af-6a73f202bca0/scratchpad
W=$1; D=$W/docs/2_agent-input/generated/agent-loop/ssot-redesign
cp $S/loopkit/state.master.json $D/state.json
mkdir -p $D/loopkit $D/fidelity
cp $S/loopkit/{LANES.md,SELF-CHECK.md,FIDELITY.md,mech.sh,slice.py,sync_docs.sh} $D/loopkit/
cp $S/fidelity/{J.json,J-summary.md,OPSF.json,OPSF-summary.md} $D/fidelity/ 2>/dev/null
[ -f $S/fidelity/new-capabilities.md ] && cp $S/fidelity/new-capabilities.{json,md} $D/fidelity/
cd $W && if ! grep -q "5.1 Loop 期間追加的 Owner 決定" docs/05_execution-plans/PLN-077_operating-workbench-ssot-polish-goal.md; then git apply $S/loopkit/pln077-5.1.patch && echo "PLN-077 §5.1 applied"; fi
P=docs/05_execution-plans/PLN-077_operating-workbench-ssot-polish-goal.md
while IFS= read -r line; do key=$(echo "$line" | cut -d"|" -f2 | tr -d " "); grep -q "^| $key |" $P || echo "$line" >> $P; done < $S/loopkit/pln077-pending.md
echo "synced docs into $W"
