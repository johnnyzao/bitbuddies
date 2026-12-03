"""Passo a dois para a TV do BitBuddies. Executar com Python e Pillow.

Design reference: conta-a-dois/src/assets/entrada/retrato-a-dois.jpeg.
Each cell is 60 × 22 px. The planted foot is at y=20.
"""

from pathlib import Path
from typing import NamedTuple

from PIL import Image, ImageColor, ImageDraw


WIDTH, HEIGHT = 60, 22
PALETTE = {
    "I": "#141923", "D": "#2a3036", "G": "#4b5455",
    "B": "#62443d", "R": "#aa6652", "P": "#e9a47e", "S": "#ffcea1",
    "C": "#d2d3bf", "W": "#fff5e8",
}
COLORS = {key: ImageColor.getcolor(value, "RGBA") for key, value in PALETTE.items()}


def stamp(im, x, y, rows):
    for dy, row in enumerate(rows.split()):
        for dx, color in enumerate(row):
            if color != ".":
                im.putpixel((x + dx, y + dy), COLORS[color])


def stroke(im, points, color):
    ImageDraw.Draw(im).line(points, fill=COLORS[color], width=1)


MAN_FRONT = """
    ..BRRRB
    .RSSSSPR
    .PSSSSSP
    RPIIIIII
    BPIWIPCI
    .BIBPSIB
    ..BIBBIB
"""
MAN_TURN = """
    ..BRRRB
    .RSSSSPR
    .PSSSSSP
    RPIIIIII
    RPBICIPI
    .BIBPSPS
    ..BIBBIB
"""
MAN_PROFILE = """
    ..BRRRB
    .RSSSSPB
    .PSSSSSP
    .RPIIIII
    .RBIICWI
    ..BIBPSSP
    ...IBBPI
"""
WOMAN_FRONT = """
    ..IDDDI
    .IDGGDDI
    IDGPDIDDI
    IDPSPSDDI
    IDBSSIBDI
    IDSSSPSDI
    IIBPPSBDI
    .DIBPRDI
"""
WOMAN_TURN = """
    ..IDDDI
    .IDGGDDI
    IDDPPGDDI
    IDSSSPDDI
    IDBSSIBDI
    IPSPSPDDI
    IIBPPBDDI
    .DBPRDII
"""
WOMAN_PROFILE = """
    ..IDDDI
    .IDGGDDI
    .DPPDGDDI
    IDSSSPDDI
    IIBSPDDDI
    SSSSPDIDI
    .BPPSBDDI
    ..BRDDII
"""
JACKET = """
    .IGBPRIDI
    IGDIWCDDI
    IWWCWWCWC
    ICCIWCICC
    IGDIWCDDI
    IDDIWCDDI
    .IDIICIDI
"""
BODICE = """
    .PSSPSP
    .DPSPSI
    .IDPSIG
    ..IDGDI
    ..IGDDI
"""
SKIRTS = {
    -2: """...IDGGDI ..IDGDDPI .IDGGDIPR IGGDDI.SR IDDII..RI""",
    -1: """...IDGGDI ..IDGDDPI ..IGDDIPR .IGDDI.SR .IDDI..RI""",
     0: """...IDGGDI ...IGDDPI ..IGDDIPR ..IDDI.SR ..IDI..RI""",
     1: """...IDGGDI ...IDGDPI ...IGDDSP ...IDGISR ...IDI.RI""",
     2: """...IDGGDI ...IDGGDDPI ....IGDDSP ....IGDISR ....IID.RI""",
}


class Beat(NamedTuple):
    # Displacement of the basin, flexion, orientation and inclination of the heads.
    hip: int
    dip: int
    gaze: int
    lean: int
    # (x relative to the centre at rest, lift of sole) of the two shoes.
    left: tuple
    right: tuple
    # Position of the handle, opening between the palms, balance of the tissue and arms.
    grip: tuple
    gap: int
    skirt: int
    swing: int
    her_dip: int | None = None
    her_lift: int = 0


BEATS = [
    Beat( 0, 0, 0, 0, (-2, 0), ( 3, 0), (30, 15), 8,  0,  0),
    Beat( 0, 0, 1, 0, (-2, 0), ( 3, 0), (30, 14), 6,  0,  0),
    Beat( 0, 1, 2, 1, (-2, 0), ( 3, 0), (30, 13), 3,  0,  0),
    Beat( 0, 0, 2, 1, (-2, 0), ( 3, 0), (30, 11), 0,  0,  1),
    Beat( 1, 1, 2, 0, (-2, 1), ( 3, 0), (31, 12), 0, -1,  1),
    Beat( 0, 1, 2, 0, (-4, 2), ( 3, 0), (30, 12), 0,  0, -1, 0, -1),
    Beat(-2, 1, 2, 0, (-5, 0), ( 3, 0), (28, 12), 0,  2, -2),
    Beat(-3, 0, 2, 0, (-5, 0), ( 2, 1), (27, 11), 0,  2, -2, 1),
    Beat(-3, 0, 2, 1, (-5, 0), ( 1, 3), (27, 10), 0,  1, -2, 0,-1),
    Beat(-2, 1, 2, 0, (-5, 0), ( 3, 2), (28, 11), 0,  0,  0, 0, 1),
    Beat( 0, 1, 2, 0, (-5, 0), ( 5, 0), (30, 12), 0, -1,  2),
    Beat( 2, 0, 2, 0, (-3, 1), ( 5, 0), (32, 11), 0, -2,  2, 1),
    Beat( 3, 0, 2,-1, (-1, 3), ( 5, 0), (33, 10), 0, -2,  2, 0,-1),
    Beat( 2, 1, 2, 0, (-2, 0), ( 5, 0), (32, 12), 0, -1,  1),
    Beat( 1, 1, 1, 0, (-2, 0), ( 3, 1), (31, 13), 3,  1,  0),
    Beat( 0, 0, 0, 0, (-2, 0), ( 3, 0), (30, 15), 6,  0,  0),
]


def leg(im, hip, foot, lift, woman, left):
    x, y = hip
    sole = 20 - lift
    # Knee bends out when tennis leaves the ground.
    knee = ((x + foot) // 2 + ((-1 if left else 1) if lift else 0),
            min(sole - 2, 17))
    path = [(x, y), knee, (foot, sole - 1)]
    stroke(im, path, "R" if woman else "D")
    stroke(im, [(a - 1, b) for a, b in path], "P" if woman else "G")
    if not woman:
        stroke(im, [(a + 1, b) for a, b in path], "I")
        if left:
            stroke(im, [(x - 1, y), (knee[0] - 1, knee[1])], "C")
    heel = foot - 2 if left else foot - 1
    stamp(im, heel, sole - 1, ".IWC CWWI" if left else "ICW. IWWC")


def sleeve(im, shoulder, elbow, hand):
    wrist = (hand[0], hand[1] - 1)
    path = [shoulder, elbow, wrist]
    stroke(im, [(x, y + 1) for x, y in path], "I")
    stroke(im, path, "D")
    stroke(im, [(x, y - 1) for x, y in path[:2]], "G")
    stamp(im, hand[0] - 1, hand[1] - 1, "IC RP")
    stamp(im, hand[0], hand[1], "SP")


def bare_arm(im, shoulder, elbow, hand):
    path = [shoulder, elbow, hand]
    stroke(im, [(x, y + 1) for x, y in path], "R")
    stroke(im, path, "P")
    stroke(im, [(x, y - 1) for x, y in path[:2]], "S")
    stamp(im, hand[0] - 1, hand[1], "SP")


def render(beat):
    im = Image.new("RGBA", (WIDTH, HEIGHT))
    man, woman = 21 + beat.hip, 38 + beat.hip
    y = beat.dip
    wy = y if beat.her_dip is None else beat.her_dip
    for origin, center, female in ((21, man, False), (38, woman, True)):
        for left, (offset, lift) in ((True, beat.left), (False, beat.right)):
            if female and lift:
                lift += beat.her_lift
            leg(im, (center + (-2 if left else 2), 14 + (wy if female else y)),
                origin + offset, lift, female, left)

    # The free arm follows the weight transfer below the waist.
    swing = beat.swing
    sleeve(im, (man - 3, 9 + y), (man - 5 + min(swing, 0), 12 + y),
           (man - 5 + min(swing * 2, 1), 15 - abs(swing) + y))
    bare_arm(im, (woman + 3, 10 + wy), (woman + 5 + max(swing, 0), 13 + wy),
             (woman + 5 + max(swing * 2, -1), 16 - abs(swing) + wy))

    gx, gy = beat.grip
    left_hand = (gx - beat.gap // 2, gy)
    right_hand = (gx + (beat.gap + 1) // 2, gy)
    sleeve(im, (man + 3, 9 + y), (man + 5, min(gy + 1, 13 + y)), left_hand)
    bare_arm(im, (woman - 2, 10 + wy), (woman - 5, min(gy + 1, 14 + wy)), right_hand)

    stamp(im, man - 4, 8 + y, JACKET)
    stamp(im, woman - 5, 13 + wy, SKIRTS[beat.skirt])
    stamp(im, woman - 3, 9 + wy, BODICE)
    stamp(im, man - 4 + beat.lean, 1 + y, (MAN_FRONT, MAN_TURN, MAN_PROFILE)[beat.gaze])
    stamp(im, woman - 4 - beat.lean, 2 + wy,
          (WOMAN_FRONT, WOMAN_TURN, WOMAN_PROFILE)[beat.gaze])
    if not beat.gap:
        # His fingers are under hers, the junction occupies three pixels horizontally.
        stamp(im, gx - 1, gy, "PSP .RB")
    return im


if __name__ == "__main__":
    atlas = Image.new("RGBA", (WIDTH * len(BEATS), HEIGHT))
    for index, beat in enumerate(BEATS):
        atlas.paste(render(beat), (index * WIDTH, 0))
    atlas.save(Path(__file__).with_name("casal-tv-danca.png"))
