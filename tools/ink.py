"""Writes the INK and OPEN tables of server.ts's math script: where the ink of each of KaTeX's
italic and bold italic letters lies, for the pair kerns that set letters evenly apart, and how
near a script or calligraphic capital stands to a bracket after it.

    python3 tools/ink.py DIR

where DIR is dist/fonts/ of the KaTeX version server.ts loads. Needs fontTools and Pillow.
Prints two lines, "var INK = {...};" and "var OPEN = {...};", to put in place of the ones in
server.ts.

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


def profiles(path, letters=LETTERS, raw=False):
    tt = TTFont(path)
    upm = tt["head"].unitsPerEm
    cmap, hmtx = tt.getBestCmap(), tt["hmtx"]
    font = ImageFont.truetype(path, SIZE)
    bands = round((TOP - BOTTOM) / BAND)
    out = {}
    for ch in letters:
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
        out[ch] = (left, right) if raw else "".join(map(code, left + right))
    return out


# OPEN: a script or calligraphic capital carries a wide italic correction (KaTeX puts it after
# the letter as a margin: 0.29 em for the script T), which TeX keeps before a bracket; but
# these capitals lean out only at the top, so that the bracket stands far off from the rest of
# the letter: "T(dx')" reads as "T (dx')". The margin before "(" or "[" is set instead so that
# the space between letter and bracket, half its average over the height they share and half
# where they come nearest, is GAP, as between an italic x and "(" (0.19 em); never nearer
# than NEAR anywhere. The margin, in 1/100 em, is never more than KaTeX's own (the script
# takes the smaller of the two).
GAP, NEAR = 20, 8


def margins(path, brackets):
    """For each capital, its margins before "(" and before "[" ."""
    out = {}
    for ch, (_, right) in profiles(path, "ABCDEFGHIJKLMNOPQRSTUVWXYZ", raw=True).items():
        out[ch] = []
        for left in brackets:
            pairs = [(l - r) for l, r in zip(left, right) if l is not None and r is not None]
            near, avg = min(pairs), sum(pairs) / len(pairs)
            out[ch].append(round(max(GAP - (near + avg) / 2, NEAR - near, 0)))
    return out


fonts = sys.argv[1].rstrip("/") + "/"
table = {"italic": profiles(fonts + "KaTeX_Math-Italic.ttf"), "bold": profiles(fonts + "KaTeX_Math-BoldItalic.ttf")}
print("var INK = " + json.dumps(table, ensure_ascii=False, separators=(",", ":")) + ";")
main = profiles(fonts + "KaTeX_Main-Regular.ttf", "([", raw=True)
brackets = [main["("][0], main["["][0]]
# (where a bracket's ink begins, from its origin; the letter's right profile is from its advance)
opens = {"script": margins(fonts + "KaTeX_Script-Regular.ttf", brackets),
         "caligraphic": margins(fonts + "KaTeX_Caligraphic-Regular.ttf", brackets)}
print("var OPEN = " + json.dumps(opens, separators=(",", ":")) + ";")
