# scripts/make_icons.py —— 生成应用图标（木质棋盘 + 黑白双子）
from PIL import Image, ImageDraw
import os

def rounded(draw, xy, r, fill):
    draw.rounded_rectangle(xy, radius=r, fill=fill)

def make(size, out):
    s = size
    img = Image.new('RGBA', (s, s), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    # 木质底
    m = int(s * 0.04)
    rounded(d, (m, m, s - m, s - m), int(s * 0.18), (217, 169, 95, 255))
    # 网格
    pad = int(s * 0.2)
    step = (s - pad * 2) / 8
    line = (92, 70, 34, 255)
    lw = max(2, int(s * 0.012))
    for k in range(9):
        pos = pad + k * step
        d.line([(pad, pos), (s - pad, pos)], fill=line, width=lw)
        d.line([(pos, pad), (pos, s - pad)], fill=line, width=lw)
    # 星位
    for gx, gy in [(2, 2), (6, 2), (2, 6), (6, 6), (4, 4)]:
        x, y = pad + gx * step, pad + gy * step
        d.ellipse((x - lw * 1.6, y - lw * 1.6, x + lw * 1.6, y + lw * 1.6), fill=line)
    # 黑子（左上）与白子（右下）
    r = step * 0.46
    bx, by = pad + 2 * step, pad + 3 * step
    d.ellipse((bx - r, by - r, bx + r, by + r), fill=(28, 28, 30, 255))
    wx, wy = pad + 6 * step, pad + 5 * step
    d.ellipse((wx - r, wy - r, wx + r, wy + r), fill=(247, 245, 239, 255))
    d.ellipse((wx - r, wy - r, wx + r, wy + r), outline=(150, 143, 130, 255), width=max(2, lw))
    img.save(out)
    print('saved', out, img.size)

os.makedirs(os.path.join(os.path.dirname(__file__), '..', 'app', 'assets'), exist_ok=True)
base = os.path.join(os.path.dirname(__file__), '..', 'app', 'assets')
make(512, os.path.join(base, 'icon-512.png'))
make(192, os.path.join(base, 'icon-192.png'))
