"""Makes NotoSansCJKjp-Regular.ttf, see README.md.

pip install fonttools
python build-cjk.py NotoSansCJK-Regular.ttc NotoSansCJKjp-Regular.ttf
"""

import sys

from fontTools import subset
from fontTools.pens.cu2quPen import Cu2QuPen
from fontTools.pens.ttGlyphPen import TTGlyphPen
from fontTools.ttLib import TTCollection, newTable

source, target = sys.argv[1:]
font = TTCollection(source).fonts[0]  # Noto Sans CJK JP

options = subset.Options()
options.layout_features = []
options.hinting = False
options.name_IDs = ["*"]
options.notdef_outline = True
options.glyph_names = False
options.drop_tables += ["GSUB", "GPOS", "GDEF", "vhea", "vmtx", "VORG", "BASE"]
subsetter = subset.Subsetter(options)
subsetter.populate(unicodes=font.getBestCmap().keys())
subsetter.subset(font)

# The line metrics of Noto Sans.
font["hhea"].ascent, font["hhea"].descent, font["hhea"].lineGap = 1069, -293, 0

# Cubic to quadratic outlines, as in fontTools' Snippets/otf2ttf.py.
order = font.getGlyphOrder()
glyphs = font.getGlyphSet()
glyf = newTable("glyf")
glyf.glyphOrder = order
glyf.glyphs = {}
for name in order:
    pen = TTGlyphPen(glyphs)
    glyphs[name].draw(Cu2QuPen(pen, 1.5, reverse_direction=True))
    glyf.glyphs[name] = pen.glyph()
font["loca"] = newTable("loca")
font["glyf"] = glyf
for name in order:
    glyph = glyf[name]
    glyph.recalcBounds(glyf)
    font["hmtx"][name] = (font["hmtx"][name][0], getattr(glyph, "xMin", 0))
maxp = font["maxp"]
maxp.tableVersion = 0x00010000
maxp.maxZones = 1
for field in (
    "maxTwilightPoints maxStorage maxFunctionDefs maxInstructionDefs "
    "maxStackElements maxSizeOfInstructions maxComponentElements maxPoints "
    "maxContours maxCompositePoints maxCompositeContours maxComponentDepth"
).split():
    setattr(maxp, field, 0)
font["post"].formatType = 3.0
del font["CFF "]
font.sfntVersion = "\x00\x01\x00\x00"
font.save(target)
