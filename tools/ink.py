"""Writes the INK table of server.ts's math script: where the ink of each of KaTeX's italic
and bold italic letters lies, for the pair kerns that set letters evenly apart.

    python3 tools/ink.py KaTeX_Math-Italic.ttf KaTeX_Math-BoldItalic.ttf

(the fonts of the KaTeX version server.ts loads, from its dist/fonts/). Needs fontTools and
Pillow. Prints one line, "var INK = {...};", to put in place of the one in server.ts.

Each letter is cut into bands 0.05 em high, from 0.80 em above the baseline to 0.30 em below.
For each band it gives where the ink begins, from the letter's origin, and where it ends,
from the letter's advance (KaTeX's width without the italic correction), in 1/100 em. Both
are written as one character each: the number + 356 as a character code ("-": no ink in that
band), so that the table is small and has no character that the script's String.raw would
take up.
"""
import json
import sys

from fontTools.ttLib import TTFont
from PIL import Image, ImageDraw, ImageFont

LETTERS = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyzαβγδεζηθικλμνξοπρστυφχψωϑϕϖϱϵς"
TOP, BOTTOM, BAND = 0.80, -0.30, 0.05  # em
SIZE = 1000  # px to the em


def code(v):
    return "-" if v is None else chr(v + 356)


def profiles(path):
    tt = TTFont(path)
    upm = tt["head"].unitsPerEm
    cmap, hmtx = tt.getBestCmap(), tt["hmtx"]
    font = ImageFont.truetype(path, SIZE)
    bands = round((TOP - BOTTOM) / BAND)
    out = {}
    for ch in LETTERS:
        if ord(ch) not in cmap:
            continue
        advance = hmtx[cmap[ord(ch)]][0] / upm
        img = Image.new("L", (3 * SIZE, 2 * SIZE), 0)
        ox, oy = SIZE, SIZE  # the origin, on the baseline
        ImageDraw.Draw(img).text((ox, oy), ch, fill=255, font=font, anchor="ls")
        px = img.load()
        left, right = [], []
        for b in range(bands):
            y0 = oy - int((TOP - b * BAND) * SIZE)
            y1 = oy - int((TOP - (b + 1) * BAND) * SIZE)
            xs = [x for y in range(y0, y1, 4) for x in range(0, 3 * SIZE, 2) if px[x, y] > 128]
            left.append(round((min(xs) - ox) / SIZE * 100) if xs else None)
            right.append(round((max(xs) - ox) / SIZE * 100 - advance * 100) if xs else None)
        out[ch] = "".join(map(code, left + right))
    return out


table = {"italic": profiles(sys.argv[1]), "bold": profiles(sys.argv[2])}
print("var INK = " + json.dumps(table, ensure_ascii=False, separators=(",", ":")) + ";")
