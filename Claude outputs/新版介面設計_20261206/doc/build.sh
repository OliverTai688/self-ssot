#!/bin/bash
# 1) 圖轉 jpg（1500 寬）2) 組 build-doc 3) 產生 docx 4) 驗證
set -e
R=/private/tmp/claude-501/-Users-pzps0964713-Documents-github-self-stucture-v1/50610380-7763-4877-b7af-6a73f202bca0/scratchpad/redesign
PY=/private/tmp/claude-501/-Users-pzps0964713-Documents-github-self-stucture-v1/0692548b-2fe3-4dea-97fd-7c48a25a2be6/scratchpad/venv/bin/python
mkdir -p $R/doc/jpg
$PY - <<PYEOF
from PIL import Image; import glob, os, json
R='$R'; dims={}
for sub in ('cur','new'):
    for f in glob.glob(f'{R}/{sub}/*.png'):
        key=f'{sub}_'+os.path.basename(f)[:-4]
        im=Image.open(f).convert('RGB'); w,h=im.size
        if w>1280: im=im.resize((1280, round(h*1280/w)), Image.LANCZOS)
        im.save(f'{R}/doc/jpg/{key}.jpg', quality=78, optimize=True, progressive=True)
        dims[key]=im.size
json.dump(dims, open(f'{R}/doc/jpg/dims.json','w'))
print('images', len(dims))
PYEOF
cd $R/doc
node -e "
const fs=require('fs');
let b=fs.readFileSync('base.js','utf8');
b=b.replace('PageNumber, PageBreak,\n} = require(\'docx\');','PageNumber, PageBreak, ImageRun,\n} = require(\'docx\');');
if(!b.includes('ImageRun,')) throw new Error('import patch failed');
const anchor=\"add(H1('附錄 A　讀過的材料'));\";
b=b.replace(anchor, fs.readFileSync('chapter.js','utf8')+'\nadd(new Paragraph({ children: [new PageBreak()] }));\n'+anchor);
fs.writeFileSync('build-doc-v3.js', b);
"
node build-doc-v3.js $R/doc/out.docx
zip -d $R/doc/out.docx '*/' >/dev/null 2>&1 || true
SK="/Users/pzps0964713/Library/Application Support/Claude/local-agent-mode-sessions/skills-plugin/d6999792-747d-4004-950a-a6ab62ddd05b/71e4ad13-6113-4172-b100-85a08671a9fd/skills/docx"
$PY "$SK/scripts/office/validate.py" $R/doc/out.docx | tail -2
