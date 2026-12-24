# scripts/make_android_icons.py —— 用 icon-512 生成 Android 全密度图标
from PIL import Image, ImageDraw
import os

SRC = os.path.join('app', 'assets', 'icon-512.png')
RES = os.path.join('android', 'app', 'src', 'main', 'res')

def rounded_board(size):
    """木质棋盘 + 黑白双子，返回 RGBA 图"""
    img = Image.new('RGBA', (size, size), (0, 0, 0, 0))
    src = Image.open(SRC).convert('RGBA').resize((size, size), Image.LANCZOS)
    img.alpha_composite(src)
    return img

def foreground(size):
    """自适应前景：透明底，棋盘居中占 66% 安全区"""
    img = Image.new('RGBA', (size, size), (0, 0, 0, 0))
    art = int(size * 0.62)
    src = Image.open(SRC).convert('RGBA').resize((art, art), Image.LANCZOS)
    off = (size - art) // 2
    img.alpha_composite(src, (off, off))
    return img

def circle_mask(img):
    mask = Image.new('L', img.size, 0)
    d = ImageDraw.Draw(mask)
    d.ellipse((0, 0, img.size[0], img.size[1]), fill=255)
    out = Image.new('RGBA', img.size, (0, 0, 0, 0))
    out.paste(img, (0, 0), mask)
    return out

densities = {'mdpi': 48, 'hdpi': 72, 'xhdpi': 96, 'xxhdpi': 144, 'xxxhdpi': 192}
fg_sizes  = {'mdpi': 108, 'hdpi': 162, 'xhdpi': 216, 'xxhdpi': 324, 'xxxhdpi': 432}

for dpi, s in densities.items():
    folder = os.path.join(RES, f'mipmap-{dpi}')
    os.makedirs(folder, exist_ok=True)
    rounded_board(s).save(os.path.join(folder, 'ic_launcher.png'))
    circle_mask(rounded_board(s)).save(os.path.join(folder, 'ic_launcher_round.png'))

for dpi, s in fg_sizes.items():
    folder = os.path.join(RES, f'mipmap-{dpi}')
    foreground(s).save(os.path.join(folder, 'ic_launcher_foreground.png'))

print('icons done')
