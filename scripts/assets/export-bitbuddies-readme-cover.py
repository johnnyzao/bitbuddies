"""Original miniature of a late-night repair in a converted city workshop."""

import json
from argparse import ArgumentParser
from dataclasses import dataclass
from pathlib import Path
from random import Random

from PIL import Image, ImageChops, ImageDraw


HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
BRAND = json.loads((ROOT / "identity/assets/brand/bitbuddies/design.json").read_text(
    encoding="utf-8"
))
P = BRAND["palette"]
ink, shell, steel, teal, ice = (P[key] for key in "YNBTM")
wall, tile, grout = "#34424e", "#475663", "#27343d"
coal, wood, honey, gold = "#212a35", "#675155", "#a57a68", "#e7b480"
lavender, rose, peach = "#8b8397", "#b58e97", "#ce9e98"
canvas = Image.new("RGB", (240, 80), wall)
draw = ImageDraw.Draw(canvas)
rect, line, poly = draw.rectangle, draw.line, draw.polygon
rng = Random(8084)


def box(x, y, w, h, color):
    rect((x, y, x + w - 1, y + h - 1), color)


def dot(x, y, color):
    draw.point((x, y), color)


def windows(x, y, width, height, lit, shade):
    for row in range(y, y + height - 1, 4):
        for col in range(x, x + width - 1, 3):
            if rng.randrange(3):
                box(col, row, 1, 2, lit if rng.randrange(4) == 0 else shade)


# Glazed wall tiles and old joinery around one continuous atelier window.
box(0, 0, 240, 4, coal)
box(0, 4, 240, 2, steel)
box(0, 30, 240, 20, tile)
for y in (30, 38, 46):
    line((0, y, 239, y), grout)
    for x in range(0, 240, 9):
        line((x, y, x, y + 7), grout)
        poly([(x+3,y+3),(x+5,y+1),(x+7,y+3),(x+5,y+5)], steel)
        dot(x+5,y+3, "#707e86")
box(40, 0, 160, 46, ink)
box(43, 0, 154, 43, wood)
box(46, 0, 148, 40, "#555d80")
for y, color in [(7,"#696987"),(14,lavender),(21,rose),(28,peach)]:
    box(46,y,148,40-y,color)

# A low tiled skyline with chimneys and attic windows at dusk.
for x,y,w in [(48,10,9),(62,8,7),(100,12,10),(154,8,12),(171,10,7),(181,14,10)]:
    box(x,y,w,1,"#81819a")
for x,y in [(68,3),(90,6),(108,2),(144,4),(168,2),(187,6)]:
    dot(x,y,"#a8b8ce")
moon = Image.new("L", (10, 10))
moon_draw = ImageDraw.Draw(moon)
moon_draw.ellipse((0,0,8,8), fill=255)
moon_draw.ellipse((3,-2,10,6), fill=0)
canvas.paste("#e1cfb9", (118,4,128,14), moon)
for x,y,w,h in [(46,26,17,14),(62,22,17,18),(78,29,18,11),
                (94,24,17,16),(111,28,21,12),(131,23,21,17),
                (152,27,19,13),(170,23,23,17)]:
    box(x,y,w,h,"#7e7387")
    poly([(x-1,y),(x+4,y-4),(x+w-5,y-4),(x+w,y)], "#756779")
    box(x+5,y-6,2,4,"#756779")
    windows(x+2, y+2, w-3, h-2, "#c8a498", "#645e73")
for x,y,w in [(46,34,21),(66,36,23),(95,34,22),(128,35,27),(159,33,20),(180,36,14)]:
    box(x,y,w,40-y,"#50566d")
    poly([(x-1,y),(x+4,y-3),(x+w-5,y-3),(x+w,y)], "#53566c")
    box(x+3,y-5,2,3,"#53566c")
for x in (74,165):
    box(x,0,3,41,wood)
    box(x+2,0,1,39,"#8a7074")
box(40,41,160,2,honey)
box(38,43,164,2,coal)

# Repaired pine boards. Their joints recede towards the central station.
box(0,50,240,30,"#51464c")
for y in (52,58,66,77):
    line((0,y,239,y), "#3c3841")
    line((0,y+1,239,y+1), "#70585a")
for y1,y2,offset in [(53,57,9),(59,65,21),(67,76,0),(78,80,30)]:
    for x in range(-10+offset,250,39):
        line((x,y1,x+(x-120)//48,y2),"#423b44")
for x,y in [(8,73),(60,62),(42,71),(143,75),(219,62),(174,69),(194,75),(15,55)]:
    line((x,y,x+7,y),"#795f5e")
    dot(x+9,y,"#795f5e")

# A workbench at left with an old oscilloscope and tiny yellow test jack.
box(0,49,54,4,ink)
poly([(0,47),(48,47),(54,50),(0,50)], honey)
for x in (4,46):
    box(x,53,4,12,coal)
    box(x,53,1,12,wood)
box(8,28,30,18,ink)
box(9,27,27,17,steel)
box(10,28,24,14,"#78828c")
box(11,29,16,12,coal)
box(12,30,14,9,"#345763")
draw.ellipse((14,32,23,37), outline=teal)
line([(14,35),(16,35),(18,33),(19,37),(21,34),(24,34)],ice)
for y in (31,35):
    box(30,y,2,2,shell)
box(30,39,2,1,gold)
box(8,44,31,3,shell)
for x in (11,14,17,20,23):
    box(x,45,2,1,steel)
line([(38,43),(41,43),(43,45),(43,47),(50,47)], coal)
box(2,59,15,4,coal)
box(2,58,15,1,steel)

# Framed edge of a hanging lamp, and a few exposed wall conduits.
line([(0,9),(19,9),(24,14),(32,14)], coal, 2)
for x in (4,15):
    box(x,8,2,3,steel)
line((29,0,29,9), ink, 2)
poly([(22,14),(26,9),(32,9),(37,14)], coal)
box(22,14,16,2,honey)
box(25,15,10,1,"#e1c4a4")

# Old server tower, coffee mug and a trailing indoor plant at right.
box(198,45,42,5,coal)
poly([(197,44),(239,44),(239,47),(193,47)],honey)
box(198,50,3,12,wood)
box(231,50,3,12,wood)
box(217,51,12,15,ink)
box(218,51,10,13,steel)
for y in (53,55,57):
    box(219,y,8,1,shell)
dot(226,61,teal)
box(202,40,5,4,"#8793a1")
box(207,40,2,3,"#8793a1")
dot(207,41,wall)
line([(203,38),(204,37),(204,36)],"#72808a")
poly([(220,35),(232,35),(230,43),(222,43)],wood)
box(219,34,14,2,honey)
for points,color in [
    ([(225,34),(217,28),(215,22),(220,24),(225,30)],steel),
    ([(225,33),(223,22),(227,17),(228,24)],teal),
    ([(226,32),(231,22),(237,19),(235,24)],"#517a7c"),
    ([(226,32),(235,29),(239,30),(234,32)],"#6d8b86"),
    ([(223,32),(216,30),(213,32),(220,34)],"#709693"),
]:
    poly(points,color)
line([(232,32),(235,35),(235,39),(237,41)], "#55797b")

# Floor shadows share a single light direction.
draw.ellipse((72,60,114,65),fill="#3e3943")
draw.ellipse((135,60,164,65),fill="#3e3943")
draw.ellipse((106,63,137,68),fill="#3e3943")


room = canvas.copy()


def mascot(x, y, left, right, lean=0, head_drop=0, moving=False):
    rows = BRAND["frames"][0]["rows32"]
    sprite = Image.new("RGBA", (right-left,32))
    for row, pixels in enumerate(rows):
        for col, code in enumerate(pixels[left:right]):
            if moving and (left == 0 and row in (20,21) and col >= 15 or
                           left == 19 and 19 <= row <= 21 and col < 5):
                continue
            if code != ".":
                sprite.putpixel((col,row), tuple(bytes.fromhex(P[code][1:])) + (255,))
    sprite = sprite.resize((sprite.width*2,64), Image.Resampling.NEAREST)
    if not moving:
        canvas.paste(sprite,(x,y),sprite)
        return
    # Each source row shares an offset with its neighbour. Feet remain on the
    # original floor line while the upper body pivots towards the test board.
    for row in range(32):
        weight = min(1.0, max(0.0, (25-row)/13))
        dx = round(lean * weight)
        dy = round(head_drop * weight)
        next_weight = min(1.0, max(0.0, (24-row)/13))
        height = 2 + round(head_drop * next_weight) - dy
        strip = sprite.crop((0,row*2,sprite.width,row*2+2))
        strip = strip.resize((strip.width,height),Image.Resampling.NEAREST)
        canvas.paste(strip,(x+dx,y+row*2+dy),strip)


# The millimetre-scale cable tips meet a cracked circuit, between the two hands.
mascot(69,8,0,18)
mascot(135,8,19,32)
line([(101,49),(106,49),(109,46),(112,46)],ink,2)
line([(103,48),(106,48),(109,45),(113,45)],honey)
line([(138,48),(134,48),(130,44),(128,44)],ink,2)
line([(137,47),(134,47),(131,44),(128,44)],teal)

def test_cart():
    for x in (108,129):
        box(x,57,3,8,coal)
        box(x,57,1,7,steel)
        box(x-1,64,5,2,ink)
    box(109,61,21,2,steel)
    box(110,60,19,1,wood)
    poly([(109,51),(130,51),(134,54),(106,54)],honey)
    box(106,55,29,3,ink)
    box(108,55,23,1,wood)
    for x in (111,127):
        box(x,46,2,6,steel)
        box(x-1,51,5,1,shell)
    poly([(110,46),(123,41),(130,45),(116,51)],shell)
    poly([(110,45),(123,40),(130,44),(116,49)],"#70a5a1")
    line([(111,45),(116,48),(129,44)],teal)
    poly([(116,44),(121,42),(125,44),(120,46)],ink)
    for x in (116,119,122,125):
        dot(x,47-(x-116)//3,gold)


test_cart()
line([(120,39),(122,37),(121,37),(123,34)],"#e5d2ac")
for x,y in [(118,38),(114,40),(124,38)]:
    dot(x,y,"#f0c995")

rest = canvas.copy()
output = rest.resize((1440,480),Image.Resampling.NEAREST)


@dataclass(frozen=True)
class Pose:
    lean: int
    drop: int
    hand: tuple
    tip: tuple


@dataclass(frozen=True)
class Beat:
    label: str
    ms: int
    zero: Pose
    one: Pose
    energy: int = 0
    flash: int = 0
    trace: int = 0


left_up = Pose(2, 1, (103,45), (111,40))
right_up = Pose(-2, 1, (138,46), (130,41))
left_near = Pose(4, 2, (106,43), (114,42))
right_near = Pose(-3, 2, (136,43), (126,41))
left_touch = Pose(5, 3, (107,44), (116,45))
right_touch = Pose(-4, 3, (135,44), (125,43))
left_brace = Pose(2, 1, (105,44), left_touch.tip)
right_brace = Pose(-1, 0, (136,44), right_touch.tip)
left_back = Pose(-3, -2, (103,43), (111,39))
right_back = Pose(3, -1, (139,43), (132,39))
left_watch = Pose(-2, -1, (103,45), (111,42))
right_watch = Pose(2, -1, (139,45), (131,42))
left_lower = Pose(0, 0, (102,47), (111,44))
right_lower = Pose(1, 0, (138,47), (130,44))

beats = [
    Beat("O 0 levanta a sonda", 220, left_up, right_up),
    Beat("Os dois alinham as pontas", 240, left_near, right_near),
    Beat("As sondas tocam na placa", 210, left_touch, right_touch, 1),
    Beat("Salta uma faísca", 150, left_brace, right_brace, 2, 1),
    Beat("Os dois recuam", 190, left_back, right_back, 3, 2),
    Beat("O sinal chega ao osciloscópio", 220, left_back, right_back, 3, 0, 1),
    Beat("O traço percorre o ecrã", 220, left_watch, right_watch, 2, 0, 2),
    Beat("O sinal estabiliza", 610, left_watch, right_watch, 2, 0, 3),
    Beat("Os dois baixam as sondas", 260, left_lower, right_lower, 1, 0, 3),
    Beat("O brilho da placa desvanece", 230, left_lower, right_lower, 0, 0, 4),
]


def arm(pose, left):
    shoulder = (95 if left else 147, 46)
    hx, hy = pose.hand
    direction = 1 if left else -1
    elbow = (hx - 3*direction, max(hy+3,48))
    line([shoulder,elbow,pose.hand], P["K"], 4)
    line([shoulder,elbow,pose.hand], P["T" if left else "O"], 2)
    box(hx-1,hy-1,3,3,P["K"])
    box(hx,hy-1,2,2,P["M" if left else "Y"])


def probe(pose, left):
    hx, hy = pose.hand
    tx, ty = pose.tip
    grip = (hx+(2 if left else -2),hy)
    end = (tx+(-2 if left else 2),ty)
    line([grip,end],ink,3)
    line([grip,end],honey if left else teal,1)
    line([end,pose.tip],"#d9b795" if left else "#bccdd9")


def energize(level, flash):
    if level:
        line([(116,45),(117,45),(119,43)],gold)
        line([(125,43),(124,43),(123,44)],ice)
    if level >= 2:
        line([(113,45),(116,47),(120,45)], ice)
        line([(121,46),(126,44),(127,44)],"#eef8e5")
        poly([(118,44),(121,43),(123,44),(120,45)],ice)
    if level == 3:
        line([(116,49),(123,46),(125,46)],teal)
        line([(114,52),(124,52)],teal)
    if flash == 1:
        line([(115,44),(117,41),(116,40),(120,36),(119,37)],gold,2)
        line([(116,43),(118,40),(117,40),(119,38)],P["W"])
        line([(115,40),(112,37)],gold)
        dot(122,38,ice)
        line([(120,39),(122,36)],ice)
    elif flash == 2:
        for points, color in [
            ([(110,36),(109,35)],gold), ([(120,34),(121,32)],"#e5d2ac"),
            ([(125,37),(127,36)], ice), ([(114,40),(113,40)],gold),
        ]:
            line(points,color)


def scope(stage):
    if not stage:
        return
    box(12,30,14,9,"#345763")
    for x in (13,17,21,25):
        dot(x,35,"#476f77")
    wave = [(12,35),(14,35),(16,32),(17,32),(18,37),
            (19,36),(20,34),(21,34),(22,35),(25,35)]
    end = {1:4, 2:8, 3:10, 4:10}[stage]
    line(wave[:end],teal if stage == 4 else ice)
    if stage != 4:
        dot(*wave[end-1],P["W"])
        box(30,39,2,2,ice)


def render(beat):
    canvas.paste(room)
    arm(beat.zero, True)
    arm(beat.one, False)
    mascot(69,8,0,18,beat.zero.lean,beat.zero.drop,True)
    mascot(135,8,19,32,beat.one.lean,beat.one.drop,True)
    test_cart()
    probe(beat.zero, True)
    probe(beat.one, False)
    energize(beat.energy,beat.flash)
    scope(beat.trace)
    return canvas.copy()


def make_gif(frames, durations, path):
    # Encode the whole sequence with one exact palette so the stationary
    # scenery and each of the approved sprite colours survive GIF decoding.
    colors = sorted({color for frame in frames for _,color in frame.getcolors()})
    assert len(colors) <= 256
    lookup = {color: index for index,color in enumerate(colors)}
    palette = [channel for color in colors for channel in color]
    palette += [0]*(768-len(palette))
    encoded = []
    for frame in frames:
        pixels = frame.tobytes()
        rgb = zip(pixels[::3], pixels[1::3], pixels[2::3])
        indexed = Image.frombytes("P", frame.size, bytes(lookup[c] for c in rgb))
        indexed.putpalette(palette)
        encoded.append(indexed.resize(output.size,Image.Resampling.NEAREST))
    encoded[0].save(path,save_all=True,append_images=encoded[1:],
                    duration=durations,disposal=1,optimize=False)
    with Image.open(path) as gif:
        assert gif.n_frames == len(frames) and "loop" not in gif.info
        for index, expected in enumerate(encoded):
            gif.seek(index)
            assert gif.info["duration"] == durations[index]
            assert not ImageChops.difference(gif.convert("RGB"),expected.convert("RGB")).getbbox()


def export_cover(destination):
    destination.mkdir(parents=True, exist_ok=True)
    output.save(destination / "turno-da-noite.png", optimize=True)
    frames = [rest, *(render(beat) for beat in beats), rest]
    durations = [650, *(beat.ms for beat in beats), 650]
    make_gif(frames, durations, destination / "turno-da-noite.gif")


def main():
    parser = ArgumentParser(description=__doc__)
    parser.add_argument("--out-dir", type=Path, default=ROOT / "docs/images")
    export_cover(parser.parse_args().out_dir)


if __name__ == "__main__":
    main()
