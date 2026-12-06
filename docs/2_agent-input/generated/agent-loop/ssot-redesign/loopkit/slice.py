#!/usr/bin/env python3
"""用法: python3 slice.py <worktree> <round> <out.json>
把該輪介面編號的設計片段（design、functions_kept、details…）切成一個小檔，並列出新版圖路徑。"""
import json, os, re, sys
wt, n, out = sys.argv[1], int(sys.argv[2]), sys.argv[3]
D = "/Users/pzps0964713/Documents/github/self-stucture-v1/Claude outputs/新版介面設計_20261206"
st = json.load(open(os.path.join(wt, "docs/2_agent-input/generated/agent-loop/ssot-redesign/state.json")))
r = next(x for x in st["rounds"] if x["n"] == n)
ids = [i for i in r["ids"] if re.match(r"^[A-Z]-\d+$", i)]
keep = ["id", "name", "old_location", "new_location", "job", "chosen", "design", "principles", "functions_kept", "ux", "details"]
items, missing = [], []
for i in ids:
    mod = json.load(open(f"{D}/content/{i[0]}.json"))
    hit = next((x for x in mod["interfaces"] if x["id"] == i), None)
    if not hit: missing.append(i); continue
    it = {k: hit.get(k) for k in keep if k in hit}
    it["new_images"] = [f"{D}/new/{f}" for f in sorted(os.listdir(f"{D}/new")) if re.match(rf"^{re.escape(i)}(-[a-z])?\.png$", f)]
    items.append(it)
json.dump({"round": n, "phase": r["phase"], "scope": r["scope"], "ids": r["ids"], "missing": missing, "interfaces": items},
          open(out, "w"), ensure_ascii=False, indent=1)
print(f"round {n}: {len(items)} interfaces, missing {missing}, {os.path.getsize(out)//1024} KB -> {out}")
