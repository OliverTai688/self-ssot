"""圓展工作台新版設計圖共用元件（柔光佈景）。

用法（每張圖一支小程式）：
    import sys; sys.path.insert(0, KIT_DIR)
    from ui_kit import *
    img, d = canvas()
    L = shell(d, module='營運', tree=[...], crumb='營運 › 總表', views=['表格','日曆'], right_tabs=['檢查器','AI'], right_on=0)
    table(d, L.cx, L.cy, L.cw, cols=[...], rows=[...])
    save(img, '/path/new/O-01.png')

座標一律用 1440×900 的邏輯座標（實際輸出 2 倍）。顏色只用 C 裡的 token；圖示只用 icon() 畫的線條圖示（lucide 風格），不用 emoji。
設計原則（每張圖都要守）：
  - 視窗即工作：一個畫面剛好放得下解決這件事需要的資訊；不是越少越好。
  - 左＝在哪（樹）、上＝怎麼看（視圖列＋篩選）、右＝發生什麼（檢查器／情境／AI）。
  - 細節鄰近展開：列內展開、右側檢查器、hover tooltip、popover，不換頁、不開大視窗。
  - 除表格外不用框線；用底色與留白分區；不巢狀卡片。
"""
from PIL import Image, ImageDraw, ImageFilter, ImageFont

FONT = '/System/Library/AssetsV2/com_apple_MobileAsset_Font7/3419f2a427639ad8c8e139149a287865a90fa17e.asset/AssetData/PingFang.ttc'
K = 2
W, H = 1440, 900
C = dict(bg='#f6f4f1', ink='#1f1f1f', sub='#5f6368', mute='#9aa0a6', line='#e6e3df', blue='#1a73e8', blueBg='#e8f0fe',
         panel='#ffffff', side='#f1efec', red='#d93025', redBg='#fce8e6', amb='#b06000', ambBg='#fef7e0', grn='#188038',
         grnBg='#e6f4ea', pur='#8430ce', purBg='#f3e8fd', gry='#5f6368', gryBg='#f1f3f4', sel='#e8f0fe', hover='#f6f8fc',
         ai='#8430ce', aiBg='#f3e8fd', shadow='#00000022')
PEOPLE = {'yz': ('宇', '戴宇星', '#1a73e8'), 'lily': ('L', 'Lily', '#8430ce'), 'ai': ('AI', 'AI', '#8430ce')}
_fonts = {}


def s(v):
    return int(round(v * K))


def F(size, weight='r'):
    key = (size, weight)
    if key not in _fonts:
        idx = {'r': 2, 'm': 6, 's': 10, 'l': 14}[weight]
        _fonts[key] = ImageFont.truetype(FONT, int(size * K), index=idx)
    return _fonts[key]


def tw(text, size=13, weight='r'):
    return F(size, weight).getlength(str(text)) / K


def fit(text, width, size=13, weight='r'):
    text = str(text)
    if tw(text, size, weight) <= width:
        return text
    while text and tw(text + '…', size, weight) > width:
        text = text[:-1]
    return text + '…'


def canvas(w=W, h=H, glow=True):
    img = Image.new('RGB', (s(w), s(h)), C['bg'])
    if glow:
        g = Image.new('RGB', (s(w), s(h)), C['bg'])
        gd = ImageDraw.Draw(g)
        for (x, y, r, col) in [(80, 60, 260, '#f9dde8'), (w - 60, 80, 300, '#d9e6fd'), (300, h, 280, '#fdebd3'), (w - 190, h - 20, 300, '#dbf1e3')]:
            gd.ellipse([s(x - r), s(y - r), s(x + r), s(y + r)], fill=col)
        img.paste(g.filter(ImageFilter.GaussianBlur(s(120))))
    return img, ImageDraw.Draw(img)


def rr(d, box, r=12, fill=None, outline=None, width=1):
    d.rounded_rectangle([s(box[0]), s(box[1]), s(box[2]), s(box[3])], radius=s(r), fill=fill,
                        outline=outline, width=s(width) if outline else 0)


def line(d, x0, y0, x1, y1, col=None, width=1):
    d.line([s(x0), s(y0), s(x1), s(y1)], fill=col or C['line'], width=max(1, s(width)))


def t(d, xy, text, size=13, color=None, weight='r', anchor='la', maxw=None):
    if maxw:
        text = fit(text, maxw, size, weight)
    d.text((s(xy[0]), s(xy[1])), str(text), font=F(size, weight), fill=color or C['ink'], anchor=anchor)


def wrap(d, x, y, text, width, size=13, color=None, weight='r', lh=None, maxlines=99):
    """中文逐字換行；回傳下一行的 y。"""
    lh = lh or size * 1.55
    out, cur = [], ''
    for ch in str(text):
        if ch == '\n':
            out.append(cur); cur = ''; continue
        if tw(cur + ch, size, weight) > width:
            out.append(cur); cur = ch
        else:
            cur += ch
    if cur:
        out.append(cur)
    for i, ln in enumerate(out[:maxlines]):
        if i == maxlines - 1 and len(out) > maxlines:
            ln = fit(ln + '…', width, size, weight)
        t(d, (x, y + i * lh), ln, size, color, weight)
    return y + min(len(out), maxlines) * lh


def chip(d, x, y, text, tone='gry', size=11, solid=False):
    w = tw(text, size, 'm') + 14
    h = size + 9
    if solid:
        rr(d, (x, y, x + w, y + h), r=h / 2, fill=C[tone])
        t(d, (x + 7, y + 3.5), text, size, '#ffffff', 'm')
    else:
        rr(d, (x, y, x + w, y + h), r=h / 2, fill=C[tone + 'Bg'] if tone + 'Bg' in C else C['gryBg'])
        t(d, (x + 7, y + 3.5), text, size, C[tone] if tone in C else C['gry'], 'm')
    return x + w + 6


def btn(d, x, y, text, kind='soft', size=12, icon_name=None):
    """kind: primary｜soft｜ghost。回傳下一個 x。"""
    iw = (size + 6) if icon_name else 0
    w = tw(text, size, 'm') + 22 + iw
    h = size + 15
    if kind == 'primary':
        rr(d, (x, y, x + w, y + h), r=h / 2, fill=C['blue']); col = '#ffffff'
    elif kind == 'soft':
        rr(d, (x, y, x + w, y + h), r=h / 2, fill=C['blueBg']); col = C['blue']
    else:
        col = C['blue']
    if icon_name:
        icon(d, x + 11, y + h / 2 - size / 2, icon_name, size, col)
    t(d, (x + 11 + iw, y + 6.5), text, size, col, 'm')
    return x + w + 8


def avatar(d, x, y, who, r=10):
    ini, _, col = PEOPLE.get(who, (who[:1], who, C['gry']))
    d.ellipse([s(x), s(y), s(x + 2 * r), s(y + 2 * r)], fill=col)
    t(d, (x + r, y + r), ini, r * 0.95, '#ffffff', 'm', anchor='mm')
    return x + 2 * r + 6


def dot(d, x, y, col, r=4):
    d.ellipse([s(x - r), s(y - r), s(x + r), s(y + r)], fill=col)


def checkbox(d, x, y, on=False, size=14):
    if on:
        rr(d, (x, y, x + size, y + size), r=4, fill=C['blue'])
        d.line([s(x + 3), s(y + size / 2), s(x + size / 2 - 1), s(y + size - 4), s(x + size - 3), s(y + 3)], fill='#ffffff', width=s(1.8))
    else:
        rr(d, (x, y, x + size, y + size), r=4, outline=C['mute'], width=1.3)


def kbd(d, x, y, text):
    w = tw(text, 10, 'm') + 10
    rr(d, (x, y, x + w, y + 17), r=4, fill=C['gryBg'])
    t(d, (x + 5, y + 2.5), text, 10, C['sub'], 'm')
    return x + w + 4


# ---------------- 圖示（lucide 風格的線條） ----------------
def icon(d, x, y, name, size=14, col=None):
    c = col or C['sub']; w = max(1, s(1.5)); S = size
    def L(*pts):
        d.line([(s(x + px * S), s(y + py * S)) for px, py in pts], fill=c, width=w, joint='curve')
    def R(x0, y0, x1, y1, r=0.12):
        d.rounded_rectangle([s(x + x0 * S), s(y + y0 * S), s(x + x1 * S), s(y + y1 * S)], radius=s(r * S), outline=c, width=w)
    def O(cx, cy, r):
        d.ellipse([s(x + (cx - r) * S), s(y + (cy - r) * S), s(x + (cx + r) * S), s(y + (cy + r) * S)], outline=c, width=w)
    if name == 'folder':
        L((0.08, 0.25), (0.4, 0.25), (0.5, 0.36), (0.92, 0.36), (0.92, 0.82), (0.08, 0.82), (0.08, 0.25))
    elif name == 'file':
        L((0.2, 0.08), (0.62, 0.08), (0.82, 0.28), (0.82, 0.92), (0.2, 0.92), (0.2, 0.08)); L((0.62, 0.08), (0.62, 0.28), (0.82, 0.28))
    elif name == 'image':
        R(0.08, 0.15, 0.92, 0.85); O(0.33, 0.38, 0.08); L((0.1, 0.78), (0.4, 0.52), (0.6, 0.7), (0.72, 0.6), (0.9, 0.78))
    elif name == 'camera':
        R(0.06, 0.28, 0.94, 0.86); O(0.5, 0.56, 0.17); L((0.32, 0.28), (0.4, 0.14), (0.6, 0.14), (0.68, 0.28))
    elif name == 'check':
        L((0.15, 0.52), (0.4, 0.76), (0.86, 0.24))
    elif name == 'bell':
        L((0.24, 0.7), (0.24, 0.45), (0.3, 0.28), (0.5, 0.16), (0.7, 0.28), (0.76, 0.45), (0.76, 0.7), (0.86, 0.78), (0.14, 0.78), (0.24, 0.7)); L((0.42, 0.88), (0.58, 0.88))
    elif name == 'clock':
        O(0.5, 0.5, 0.42); L((0.5, 0.25), (0.5, 0.5), (0.68, 0.6))
    elif name == 'chat':
        L((0.1, 0.2), (0.9, 0.2), (0.9, 0.7), (0.45, 0.7), (0.25, 0.88), (0.25, 0.7), (0.1, 0.7), (0.1, 0.2))
    elif name == 'sparkle':
        L((0.5, 0.06), (0.6, 0.4), (0.94, 0.5), (0.6, 0.6), (0.5, 0.94), (0.4, 0.6), (0.06, 0.5), (0.4, 0.4), (0.5, 0.06))
    elif name == 'link':
        R(0.06, 0.38, 0.52, 0.62, 0.3); R(0.48, 0.38, 0.94, 0.62, 0.3)
    elif name == 'upload':
        L((0.5, 0.7), (0.5, 0.12)); L((0.28, 0.32), (0.5, 0.12), (0.72, 0.32)); L((0.12, 0.66), (0.12, 0.88), (0.88, 0.88), (0.88, 0.66))
    elif name == 'filter':
        L((0.08, 0.16), (0.92, 0.16), (0.58, 0.54), (0.58, 0.86), (0.42, 0.78), (0.42, 0.54), (0.08, 0.16))
    elif name == 'plus':
        L((0.5, 0.15), (0.5, 0.85)); L((0.15, 0.5), (0.85, 0.5))
    elif name == 'lock':
        R(0.18, 0.46, 0.82, 0.9); L((0.3, 0.46), (0.3, 0.3), (0.4, 0.14), (0.6, 0.14), (0.7, 0.3), (0.7, 0.46))
    elif name == 'user':
        O(0.5, 0.32, 0.18); L((0.16, 0.9), (0.24, 0.66), (0.5, 0.58), (0.76, 0.66), (0.84, 0.9))
    elif name == 'users':
        O(0.36, 0.34, 0.15); L((0.08, 0.88), (0.14, 0.66), (0.36, 0.58), (0.58, 0.66), (0.64, 0.88)); O(0.7, 0.3, 0.12); L((0.74, 0.58), (0.9, 0.66), (0.94, 0.84))
    elif name == 'calendar':
        R(0.1, 0.18, 0.9, 0.9); L((0.1, 0.38), (0.9, 0.38)); L((0.32, 0.08), (0.32, 0.26)); L((0.68, 0.08), (0.68, 0.26))
    elif name == 'chevL':
        L((0.62, 0.18), (0.32, 0.5), (0.62, 0.82))
    elif name == 'chevR':
        L((0.38, 0.18), (0.68, 0.5), (0.38, 0.82))
    elif name == 'chevD':
        L((0.2, 0.36), (0.5, 0.66), (0.8, 0.36))
    elif name == 'search':
        O(0.42, 0.42, 0.28); L((0.62, 0.62), (0.9, 0.9))
    elif name == 'note':
        R(0.14, 0.08, 0.86, 0.92); L((0.3, 0.32), (0.7, 0.32)); L((0.3, 0.5), (0.7, 0.5)); L((0.3, 0.68), (0.55, 0.68))
    elif name == 'eye':
        L((0.04, 0.5), (0.28, 0.24), (0.5, 0.18), (0.72, 0.24), (0.96, 0.5), (0.72, 0.76), (0.5, 0.82), (0.28, 0.76), (0.04, 0.5)); O(0.5, 0.5, 0.14)
    elif name == 'brain':
        O(0.36, 0.4, 0.22); O(0.64, 0.4, 0.22); O(0.4, 0.66, 0.2); O(0.62, 0.66, 0.2)
    elif name == 'tool':
        L((0.12, 0.88), (0.56, 0.44)); O(0.68, 0.32, 0.2)
    elif name == 'repeat':
        L((0.14, 0.42), (0.14, 0.28), (0.8, 0.28)); L((0.68, 0.14), (0.82, 0.28), (0.68, 0.42)); L((0.86, 0.58), (0.86, 0.72), (0.2, 0.72)); L((0.32, 0.86), (0.18, 0.72), (0.32, 0.58))
    elif name == 'flag':
        L((0.2, 0.92), (0.2, 0.1), (0.8, 0.1), (0.66, 0.32), (0.8, 0.54), (0.2, 0.54))
    elif name == 'receipt':
        L((0.2, 0.06), (0.8, 0.06), (0.8, 0.94), (0.68, 0.86), (0.56, 0.94), (0.44, 0.86), (0.32, 0.94), (0.2, 0.86), (0.2, 0.06)); L((0.34, 0.32), (0.66, 0.32)); L((0.34, 0.52), (0.66, 0.52))
    elif name == 'columns':
        R(0.08, 0.12, 0.92, 0.88); L((0.5, 0.12), (0.5, 0.88))
    elif name == 'list':
        for yy in (0.25, 0.5, 0.75):
            L((0.3, yy), (0.9, yy)); O(0.13, yy, 0.03)
    elif name == 'more':
        for xx in (0.2, 0.5, 0.8):
            O(xx, 0.5, 0.05)
    else:
        O(0.5, 0.5, 0.4)
    return x + size + 6


# ---------------- 版面 ----------------
class Layout:
    pass


def shell(d, module, tree, crumb, views=None, right_tabs=None, right_on=0, right_w=372, left=True, actions=None, saved='已保存'):
    """畫外殼並回傳 Layout：cx, cy, cw, ch（中間可用區），rx, ry, rw（右側可用區，沒有就 None）。
    tree：[(段名, [(項目, 計數, 是否選取, 縮排層級?)...]), ...]
    views：上方視圖列（第一個是選取）。actions：中間右上的動作 [(文字, 'primary'|'soft')]。"""
    L = Layout()
    t(d, (26, 24), '圓展', 15, weight='s')
    rr(d, (20, 54, 104, 84), r=15, fill=C['panel'])
    icon(d, 32, 62, 'plus', 13, C['ink']); t(d, (50, 61), '建立', 13, weight='m')
    mods = [('日誌', 'note'), ('營運', 'calendar'), ('專案', 'folder'), ('金流', 'receipt'), ('訊號', 'bell'), ('AI', 'sparkle')]
    for i, (m, ic) in enumerate(mods):
        y = 104 + i * 38
        on = m == module
        if on:
            rr(d, (14, y - 7, 140, y + 23), r=15, fill=C['blueBg'])
        icon(d, 26, y + 1, ic, 14, C['blue'] if on else C['sub'])
        t(d, (48, y), m, 13.5, C['blue'] if on else C['ink'], 's' if on else 'r')
    x0 = 152
    if left:
        rr(d, (152, 14, 352, 886), r=18, fill=C['side'])
        y = 34
        for sec, items in tree:
            if sec:
                t(d, (170, y), sec, 11, C['mute'], 'm'); y += 24
            for it in items:
                nm, cnt, on = it[0], it[1], it[2]
                lvl = it[3] if len(it) > 3 else 0
                if on:
                    rr(d, (160, y - 6, 344, y + 21), r=10, fill=C['panel'])
                t(d, (178 + lvl * 14, y), nm, 12.5, C['ink'], 'm' if on else 'r', maxw=140 - lvl * 14)
                if cnt not in (None, '', 0):
                    t(d, (334, y), str(cnt), 11.5, C['red'] if str(cnt).startswith('!') else C['sub'], anchor='ra')
                y += 31
            y += 8
        x0 = 364
    has_right = bool(right_tabs)
    right_x = W - 18 - right_w if has_right else W - 14
    cx0, cx1 = x0 + 6, right_x - 12
    t(d, (cx0 + 8, 22), crumb, 12.5, C['sub'], maxw=360)
    # 視圖列（右上）＋存檔狀態
    xr = cx1 - 4
    if views:
        widths = [tw(v, 12, 'm') + 20 for v in views]
        total = sum(widths) + 6 * (len(views) - 1) + 8
        xv = xr - total
        rr(d, (xv - 4, 14, xr, 42), r=14, fill='#ebe8e4')
        for i, v in enumerate(views):
            if i == 0:
                rr(d, (xv, 17, xv + widths[i], 39), r=11, fill=C['panel'])
            t(d, (xv + 10, 21), v, 12, C['ink'] if i == 0 else C['sub'], 'm' if i == 0 else 'r')
            xv += widths[i] + 6
        xr = xr - total - 14
    if saved:
        icon(d, xr - tw(saved, 11.5) - 20, 21, 'check', 12, C['grn']); t(d, (xr, 21), saved, 11.5, C['sub'], anchor='ra')
    rr(d, (cx0, 52, cx1, 886), r=20, fill=C['panel'])
    L.cx, L.cy, L.cw, L.ch = cx0 + 22, 72, (cx1 - cx0) - 44, 886 - 72 - 18
    L.cx1 = cx1 - 22
    if actions:
        xa = L.cx1
        for txt, kind in reversed(actions):
            w = tw(txt, 12, 'm') + 22
            xa -= w
            btn(d, xa, 68, txt, kind)
            xa -= 8
    if has_right:
        rr(d, (right_x, 14, W - 18, 886), r=18, fill=C['side'])
        n = len(right_tabs)
        rr(d, (right_x + 12, 24, W - 30, 52), r=14, fill='#e9e6e2')
        half = (W - 30 - right_x - 12) / n
        for i, rt in enumerate(right_tabs):
            xa = right_x + 12 + i * half
            if i == right_on:
                rr(d, (xa + 3, 27, xa + half - 3, 49), r=11, fill=C['panel'])
            t(d, (xa + half / 2, 31), rt, 12, C['ink'] if i == right_on else C['sub'], 'm', anchor='ma')
        L.rx, L.ry, L.rw = right_x + 18, 68, right_w - 36
    else:
        L.rx = L.ry = L.rw = None
    return L


def title(d, L, eyebrow, text, sub=None):
    t(d, (L.cx, L.cy), eyebrow, 12, C['sub'])
    t(d, (L.cx, L.cy + 18), text, 21, weight='s', maxw=L.cw - 240)
    y = L.cy + 52
    if sub:
        y = wrap(d, L.cx, L.cy + 50, sub, L.cw - 40, 12.5, C['sub']) + 4
    return y


def filters(d, x, y, items, active=0, search='搜尋', extra=None, width=None):
    """篩選列：[文字] 第 active 個為選取；search 為 None 不畫搜尋框；extra 是右側小按鈕文字清單。回傳下一個 y。"""
    xx = x
    for i, it in enumerate(items):
        w = tw(it, 12, 'm') + 20
        if i == active:
            rr(d, (xx, y, xx + w, y + 26), r=13, fill=C['blueBg'])
        t(d, (xx + 10, y + 5), it, 12, C['blue'] if i == active else C['sub'], 'm' if i == active else 'r')
        xx += w + 4
    if search:
        sw = 180
        x1 = x + (width or 600)
        rr(d, (x1 - sw, y, x1, y + 26), r=13, fill=C['bg'])
        icon(d, x1 - sw + 10, y + 6, 'search', 13, C['mute']); t(d, (x1 - sw + 30, y + 5), search, 12, C['mute'])
        xx = x1 - sw - 8
    if extra:
        x1 = (x + (width or 600)) - (190 if search else 0)
        for e in reversed(extra):
            w = tw(e, 12) + 34
            x1 -= w
            icon(d, x1 + 8, y + 6, 'filter', 12, C['sub']); t(d, (x1 + 24, y + 5), e, 12, C['sub'])
            x1 -= 6
    return y + 38


def cell_draw(d, x, y, w, v, size=12.5, align='l'):
    """v 可以是：字串｜{'chip':(文字,tone)}｜{'chips':[(文字,tone)...]}｜{'who':'yz'}｜{'check':bool}
    ｜{'muted':文字}｜{'bold':文字}｜{'bar':0~1}｜{'ai':文字}（AI 備註）｜{'note':文字}（人的備註）｜{'icon':名稱,'text':文字}"""
    if isinstance(v, dict):
        if 'chip' in v:
            chip(d, x, y - 2, v['chip'][0], v['chip'][1])
        elif 'chips' in v:
            xx = x
            for c_ in v['chips']:
                xx = chip(d, xx, y - 2, c_[0], c_[1])
        elif 'who' in v:
            xx = avatar(d, x, y - 3, v['who'], 9)
            t(d, (xx, y), PEOPLE.get(v['who'], ('', v['who'], ''))[1], size)
        elif 'check' in v:
            checkbox(d, x, y, v['check'])
        elif 'muted' in v:
            t(d, (x if align == 'l' else x + w, y), v['muted'], size, C['mute'], anchor='la' if align == 'l' else 'ra', maxw=w)
        elif 'bold' in v:
            t(d, (x if align == 'l' else x + w, y), v['bold'], size, weight='s', anchor='la' if align == 'l' else 'ra', maxw=w)
        elif 'bar' in v:
            rr(d, (x, y + 4, x + w - 30, y + 10), r=3, fill=C['gryBg'])
            rr(d, (x, y + 4, x + (w - 30) * v['bar'], y + 10), r=3, fill=C['blue'])
            t(d, (x + w, y), f"{int(v['bar'] * 100)}%", 11, C['sub'], anchor='ra')
        elif 'ai' in v:
            icon(d, x, y + 1, 'sparkle', 12, C['ai']); t(d, (x + 17, y), v['ai'], 12, C['ai'], maxw=w - 18)
        elif 'note' in v:
            icon(d, x, y + 1, 'note', 12, C['sub']); t(d, (x + 17, y), v['note'], 12, C['sub'], maxw=w - 18)
        elif 'icon' in v:
            icon(d, x, y + 1, v['icon'], 13, v.get('col', C['sub'])); t(d, (x + 19, y), v.get('text', ''), size, maxw=w - 20)
        elif 'red' in v:
            t(d, (x if align == 'l' else x + w, y), v['red'], size, C['red'], 'm', anchor='la' if align == 'l' else 'ra', maxw=w)
        elif 'grn' in v:
            t(d, (x if align == 'l' else x + w, y), v['grn'], size, C['grn'], 'm', anchor='la' if align == 'l' else 'ra', maxw=w)
        return
    if align == 'r':
        t(d, (x + w, y), v, size, anchor='ra', maxw=w)
    else:
        t(d, (x, y), v, size, maxw=w)


def table(d, x, y, w, cols, rows, row_h=40, selected=None, groups=None, hover=None, expand=None, size=12.5):
    """cols：[(標題, 寬度比例, 'l'|'r')]；rows：[[cell...]]；groups：{列索引: '分組名'}；
    selected：選取列（淺藍底）；hover：hover 列（極淺底）；expand：{列索引: 函式(d,x,y,w)->高度} 列內展開。回傳結束 y。"""
    tot = sum(c[1] for c in cols)
    ws = [w * c[1] / tot for c in cols]
    xs = [x]
    for ww in ws[:-1]:
        xs.append(xs[-1] + ww)
    for i, c in enumerate(cols):
        al = c[2] if len(c) > 2 else 'l'
        pad = 10
        t(d, (xs[i] + pad if al == 'l' else xs[i] + ws[i] - pad, y), c[0], 11.5, C['sub'], 'm', anchor='la' if al == 'l' else 'ra')
    y += 24
    line(d, x, y, x + w, y)
    for ri, r in enumerate(rows):
        if groups and ri in groups:
            y += 6
            t(d, (x + 10, y + 6), groups[ri], 11.5, C['mute'], 'm')
            y += 26
        if selected == ri:
            rr(d, (x - 4, y + 2, x + w + 4, y + row_h - 2), r=8, fill=C['sel'])
        elif hover == ri:
            rr(d, (x - 4, y + 2, x + w + 4, y + row_h - 2), r=8, fill=C['hover'])
        for ci, v in enumerate(r):
            al = cols[ci][2] if len(cols[ci]) > 2 else 'l'
            cell_draw(d, xs[ci] + 10, y + row_h / 2 - 9, ws[ci] - 20, v, size, al)
        y += row_h
        if expand and ri in expand:
            hgt = expand[ri](d, x + 24, y + 4, w - 48)
            y += hgt + 8
        line(d, x, y, x + w, y)
    return y


def kv(d, x, y, pairs, kw=86, w=300, size=12.5, gap=28):
    for k, v in pairs:
        t(d, (x, y), k, 12, C['sub'])
        cell_draw(d, x + kw, y, w - kw, v, size)
        y += gap
    return y


def section(d, x, y, text, right=None):
    t(d, (x, y), text, 12, C['sub'], 'm')
    if right:
        t(d, right[0], right[1], 12, C['blue'], 'm', anchor='ra')
    return y + 24


def notes(d, x, y, w, items, add_box=True):
    """備註串：[(who, 文字, 時間)]；who='ai' 會標 AI 與紫色。"""
    for who, text, when in items:
        avatar(d, x, y, who, 10)
        name = PEOPLE.get(who, ('', who, ''))[1]
        t(d, (x + 28, y + 1), name, 12, C['ai'] if who == 'ai' else C['ink'], 'm')
        if who == 'ai':
            chip(d, x + 32 + tw(name, 12, 'm'), y - 1, 'AI 備註', 'pur', 10)
        t(d, (x + w, y + 1), when, 11, C['mute'], anchor='ra')
        y = wrap(d, x + 28, y + 22, text, w - 28, 12.5, C['ink']) + 10
    if add_box:
        rr(d, (x, y, x + w, y + 34), r=17, fill=C['panel'])
        t(d, (x + 14, y + 9), '加備註… @ 提及、/ 叫 AI', 12, C['mute'])
        y += 44
    return y


def popover(img, d, x, y, w, h, draw_fn=None, arrow=None):
    """浮在上層的小視窗（hover 卡、popover、日期選擇器）。draw_fn(d, x, y, w, h)。"""
    sh = Image.new('RGBA', img.size, (0, 0, 0, 0))
    sd = ImageDraw.Draw(sh)
    sd.rounded_rectangle([s(x), s(y + 6), s(x + w), s(y + h + 6)], radius=s(14), fill=(0, 0, 0, 46))
    sh = sh.filter(ImageFilter.GaussianBlur(s(10)))
    img.paste(sh, (0, 0), sh)
    d2 = ImageDraw.Draw(img)
    rr(d2, (x, y, x + w, y + h), r=14, fill=C['panel'])
    if draw_fn:
        draw_fn(d2, x, y, w, h)
    return d2


def tooltip(img, d, x, y, text, w=None):
    w = w or tw(text, 11.5) + 20
    return popover(img, d, x, y, w, 28, lambda dd, xx, yy, ww, hh: t(dd, (xx + 10, yy + 7), text, 11.5, C['ink']))


def marker(d, x, y, n):
    """設計說明的編號圓點（紅底白字），文字裡用 ①②③ 對應。"""
    d.ellipse([s(x - 10), s(y - 10), s(x + 10), s(y + 10)], fill=C['red'])
    t(d, (x, y), str(n), 11, '#ffffff', 's', anchor='mm')


def thumbs(d, x, y, w, items, cols=4, th=92):
    """檔案縮圖格：[(檔名, 'image'|'file'|'folder'|'pdf', 選取?)]。回傳結束 y。"""
    gw = (w - (cols - 1) * 12) / cols
    for i, it in enumerate(items):
        nm, kind = it[0], it[1]
        on = len(it) > 2 and it[2]
        cx = x + (i % cols) * (gw + 12)
        cy = y + (i // cols) * (th + 44)
        rr(d, (cx, cy, cx + gw, cy + th), r=10, fill=C['sel'] if on else C['bg'])
        ic = {'image': 'image', 'pdf': 'file', 'file': 'file', 'folder': 'folder'}.get(kind, 'file')
        icon(d, cx + gw / 2 - 14, cy + th / 2 - 14, ic, 28, C['blue'] if kind == 'folder' else C['mute'])
        if kind == 'pdf':
            chip(d, cx + 8, cy + 8, 'PDF', 'red', 9)
        t(d, (cx + 4, cy + th + 8), nm, 11.5, maxw=gw - 8)
    rows_ = (len(items) + cols - 1) // cols
    return y + rows_ * (th + 44)


def bubble(d, x, y, w, who, text, mine=False, size=12.5):
    """對話氣泡；回傳下一個 y。"""
    lines_w = min(w - 60, tw(text, size) + 28)
    if mine:
        bx1 = x + w; bx0 = bx1 - lines_w
    else:
        avatar(d, x, y, who, 11); bx0 = x + 30; bx1 = bx0 + lines_w
    # 量高度
    tmp_lines = max(1, int(tw(text, size) // (lines_w - 28)) + 1)
    h = tmp_lines * size * 1.55 + 16
    rr(d, (bx0, y, bx1, y + h), r=14, fill=C['blueBg'] if mine else C['bg'])
    wrap(d, bx0 + 14, y + 8, text, lines_w - 28, size)
    return y + h + 10


def phone(img, d, x, y, w=250, h=500, draw_fn=None):
    """手機外框（拍照收單等現場情境）。draw_fn(d, x, y, w, h) 畫在螢幕區。"""
    rr(d, (x, y, x + w, y + h), r=34, fill='#1f1f1f')
    sx, sy, sw, sh_ = x + 10, y + 14, w - 20, h - 28
    rr(d, (sx, sy, sx + sw, sy + sh_), r=26, fill=C['panel'])
    if draw_fn:
        draw_fn(d, sx, sy, sw, sh_)
    return (sx, sy, sw, sh_)


def save(img, path):
    img.save(path, optimize=True)
