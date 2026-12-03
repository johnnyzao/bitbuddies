"""Export BitBuddies resources from approved grids."""

import json
from pathlib import Path

from PIL import Image, ImageColor, ImageDraw, ImageFont


root = Path(__file__).resolve().parent
design = json.loads((root / "design.json").read_text(encoding="utf-8"))
palette = {key: ImageColor.getcolor(color, "RGBA") for key, color in design["palette"].items()}
palette["."] = (0, 0, 0, 0)
frames = design["frames"]


def sprite(rows, size):
    if len(rows) != size or any(len(row) != size for row in rows):
        raise ValueError(f"Invalid grid for a sprite of {size} px.")
    image = Image.new("RGBA", (size, size))
    image.putdata([palette[key] for row in rows for key in row])
    return image


def application_icon(size, zoom, background=(0, 0, 0, 0)):
    image = Image.new("RGBA", (size, size), background)
    edge = 32 * zoom
    inset = (size - edge) // 2
    image.alpha_composite(icon.resize((edge, edge), Image.Resampling.NEAREST), (inset, inset))
    return image


icon = sprite(frames[0]["rows32"], 32)
icon.save(root / "icon-32.png", optimize=True)
sprite(frames[0]["rows16"], 16).save(root / "icon-16.png", optimize=True)
application_icon(192, 5).save(root / "icon-192.png", optimize=True)
application_icon(512, 14).save(root / "icon-512.png", optimize=True)
application_icon(180, 5, ImageColor.getcolor("#142330", "RGBA")).save(root / "apple-touch-icon.png", optimize=True)

sprites = [sprite(frame["rows32"], 32) for frame in frames]
sheet = Image.new("RGBA", (32 * len(sprites), 32))
for index, image in enumerate(sprites):
    sheet.paste(image, (32 * index, 0))
sheet.save(root / "frames.png", optimize=True)
icon.save(
    root / "animated.png", save_all=True, append_images=sprites[1:],
    duration=[frame["durationMs"] for frame in frames], loop=0, disposal=0, blend=0,
)

cover = Image.new("RGBA", (1200, 630), ImageColor.getcolor("#142330", "RGBA"))
cover.alpha_composite(icon.resize((320, 320), Image.Resampling.NEAREST), (123, 155))
font = root.parent / "fonts" / "pixelifysans.ttf"
draw = ImageDraw.Draw(cover)
draw.text((487, 265), design["name"], font=ImageFont.truetype(font, 100), fill="#F2FBFF", anchor="lm")
draw.text((493, 365), design["slogans"]["en"], font=ImageFont.truetype(font, 40), fill="#A9E9E9", anchor="lm")
cover.convert("RGB").save(root / "share.png", optimize=True)

coins = root.parents[2] / "tostoes" / "adaptacao"
coin = Image.open(coins / "farol-crista-64.png").convert("RGBA")
stamp = (
    "...###...",
    "..#####..",
    ".#XX###X#.",
    "#X##X#XX#",
    "#X##X##X#",
    ".#XX###X#.",
    "..#####..",
    "...###...",
)
stamp_colors = {"#": (237, 228, 201, 254), "X": palette["Y"]}
for y, row in enumerate(stamp, 27):
    for x, pixel in enumerate(row, 27):
        if pixel in stamp_colors:
            coin.putpixel((x, y), stamp_colors[pixel])
coin.save(coins / "bitbuddies-64.png", optimize=True)
