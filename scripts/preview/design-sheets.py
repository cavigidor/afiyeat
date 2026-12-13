#!/usr/bin/env python3
"""CP16: build labelled side-by-side sheets from design-compare shots - CP16B: previous release candidate |
approved CP16A preview | final CP16B design (CP16A: Current | Host Grotesk).

  python3 scripts/preview/design-sheets.py <shots-dir> <out-dir>

Each sheet pairs the same scene, viewport, theme and text size, so the content is identical.
Sheets are JPEG at phone width 360 px per column to keep the repository small.
"""
import glob
import os
import re
import sys

from PIL import Image, ImageDraw, ImageFont

src, out = sys.argv[1], sys.argv[2]
os.makedirs(out, exist_ok=True)
LABELS = {'rc': 'Before: CP15.1 release candidate', 'current': 'Before: CP15.1 release candidate', 'host': 'CP16A approved preview', 'final': 'After: CP16B'}
ORDER = ['rc', 'current', 'host', 'final']
try:
    font = ImageFont.truetype('/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf', 15)
except OSError:
    font = ImageFont.load_default()

groups = {}
for f in glob.glob(os.path.join(src, '*.png')):
    m = re.match(r'(.+)__(\w+)__(\w+)__(\w+?)(?:__text([\d.]+))?\.png$', os.path.basename(f))
    if not m:
        continue
    scene, vp, theme, design, text = m.groups()
    groups.setdefault((scene, vp, theme, text or '1'), {})[design] = f

count = 0
for (scene, vp, theme, text), files in sorted(groups.items()):
    designs = [d for d in ORDER if d in files]
    if len(designs) < 1:
        continue
    ims = [Image.open(files[d]).convert('RGB') for d in designs]
    col = 360 if vp not in ('desktop',) else 640
    ims = [i.resize((col, round(i.height * col / i.width))) for i in ims]
    head, gap = 28, 12
    h = max(i.height for i in ims) + head
    sheet = Image.new('RGB', (col * len(ims) + gap * (len(ims) - 1), h), 'white')
    draw = ImageDraw.Draw(sheet)
    for j, (d, im) in enumerate(zip(designs, ims)):
        x = j * (col + gap)
        draw.text((x + 4, 6), LABELS[d], fill='black', font=font)
        sheet.paste(im, (x, head))
    suffix = f'__text{text}' if text != '1' else ''
    sheet.save(os.path.join(out, f'{scene}__{vp}__{theme}{suffix}.jpg'), quality=72, optimize=False)
    count += 1
print(f'{count} sheets written to {out}')
