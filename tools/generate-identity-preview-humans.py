"""Draw original gallery figures. Does not load the application renderer or LPC artwork."""

from pathlib import Path
from PIL import Image, ImageDraw, ImageOps

OUT = Path(__file__).resolve().parents[1] / 'identity/assets/agents/human-previews'
W, H = 24, 34
INK = '#202a32'
PLUM = '#583d39'
SOLE = '#142027'

# Hair, hair light, skin, skin light, skin shade, workwear, workwear light, workwear shade, trousers.
CAST = (
    ('#222c35', '#526072', '#c78760', '#e7aa7a', '#9d624c', '#285768', '#4b8492', '#1d3d4c', '#354552'),
    ('#825044', '#ae7761', '#dc9e7d', '#f4c5a6', '#ac6d5f', '#56698c', '#a8bed7', '#3b4a69', '#34364e'),
    ('#312c29', '#685241', '#a76e50', '#d99a6d', '#814f44', '#37634e', '#65866c', '#254635', '#67554b'),
)

# Front/back feet alternate visible support. The profile uses a stride with a passing pose.
LIFT_A = (0, 0, 0, 0, 0, -1, -2, -1)
LIFT_B = (0, -1, -2, -1, 0, 0, 0, 0)
STRIDE = (-3, -2, 0, 2, 3, 2, 0, -2)


def figure(person, direction, walk=None, blink=False):
    if direction == 3:
        return ImageOps.mirror(figure(person, 1, walk, blink))
    im = Image.new('RGBA', (W, H))
    d = ImageDraw.Draw(im)
    hair, shine, skin, light, shade, shirt, shirt_light, shirt_shade, trousers = CAST[person]
    side, back = direction == 1, direction == 2
    moving = walk is not None
    y_a, y_b = (LIFT_A[walk], LIFT_B[walk]) if moving else (0, 0)
    bob = -1 if moving and walk in (2, 6) else 0

    def rect(x0, y0, x1, y1, color):
        d.rectangle((x0, y0, x1, y1), fill=color)

    def poly(pts, color):
        d.polygon(pts, fill=color)

    def upper(pts, color):
        poly([(x, y + bob) for x, y in pts], color)

    def urect(x0, y0, x1, y1, color):
        rect(x0, y0 + bob, x1, y1 + bob, color)

    def leg(start, end, lift, far=False):
        toe = end - 1 if side else end
        poly([(start-2, 22+bob), (start+2, 22+bob), (end+2, 29+lift),
              (toe+2, 30+lift), (toe-2, 30+lift), (end-2, 28+lift)], INK)
        poly([(start-1, 24+bob), (start+1, 24+bob), (end+1, 28+lift), (end-1, 28+lift)],
             shirt_shade if far else trousers)
        rect(toe-1, 29+lift, toe+1, 29+lift, shirt_shade if far else '#506071')
        rect(toe-2, 30+lift, toe+2, 30+lift, SOLE)

    if side:
        stride = STRIDE[walk] if moving else 0
        leg(13, 13 - stride, y_a, True)
        leg(11, 11 + stride, y_b)
    else:
        leg(9, 8 if moving and walk in (0, 1) else 9, y_a)
        leg(14, 15 if moving and walk in (4, 5) else 14, y_b)

    upper([(8, 15), (16, 15), (18, 18), (18, 23), (16, 26), (8, 26), (6, 23), (6, 18)], INK)
    upper([(8, 16), (15, 16), (17, 18), (17, 23), (15, 25), (9, 25), (7, 23), (7, 18)], shirt_shade)
    upper([(8, 17), (15, 17), (16, 19), (15, 23), (9, 23), (8, 21)], shirt)
    urect(9, 17, 14, 17, shirt_light)
    if side:
        shift = -1 if moving and walk >= 4 else 0
        upper([(10, 17), (13, 17), (14+shift, 21), (13+shift, 24), (10+shift, 24), (9, 21)], INK)
        urect(10, 18, 12, 21, shirt_light if person == 1 else shirt)
        urect(11+shift, 22, 12+shift, 23, skin)
    else:
        for x, phase in [(5, y_b), (17, y_a)]:
            delta = -1 if phase < 0 else 0
            upper([(x+1, 17), (x+2, 18), (x+2, 23+delta), (x, 24+delta), (x-1, 22+delta), (x-1, 19)], INK)
            urect(x, 19, x+1, 21+delta, shirt)
            urect(x, 22+delta, x+1, 23+delta, shade if back else skin)
        if not back:
            urect(11, 18, 11, 24, shirt_shade)
            if person == 0:
                urect(13, 20, 15, 21, '#81a8aa')
            if person == 2:
                urect(11, 21, 13, 23, '#b8c5bd')

    if side:
        upper([(7, 5), (10, 3), (16, 4), (19, 7), (19, 12), (16, 16), (9, 16), (7, 14), (5, 12), (6, 8)], INK)
        upper([(7, 8), (9, 6), (15, 6), (17, 9), (17, 13), (15, 15), (9, 15), (7, 13), (6, 12)], skin)
        urect(7, 10, 9, 11, light)
        urect(7, 12, 8, 12, light)
        urect(9, 14, 14, 14, shade)
        upper([(8, 5), (11, 4), (16, 5), (18, 8), (18, 12), (15, 14), (14, 11), (12, 8), (8, 8)], hair)
        urect(10, 5, 15, 5, shine)
        urect(8, 10 if not blink else 11, 9, 10 if not blink else 11, INK)
        if person == 1:
            upper([(16, 10), (19, 11), (20, 13), (19, 16), (16, 16), (15, 14)], hair)
            urect(17, 12, 18, 13, shine)
    else:
        upper([(7, 5), (10, 3), (14, 3), (17, 5), (18, 7), (18, 10), (19, 11),
               (18, 14), (15, 16), (9, 16), (6, 14), (5, 11), (6, 10), (6, 7)], INK)
        if back:
            upper([(7, 7), (10, 4), (14, 4), (17, 7), (17, 13), (15, 15), (9, 15), (7, 13)], hair)
            urect(9, 5, 13, 5, shine)
            urect(10, 14, 13, 15, shade)
        else:
            upper([(7, 8), (10, 6), (14, 6), (17, 8), (17, 12), (16, 14), (14, 15), (10, 15), (7, 13)], skin)
            urect(9, 8, 14, 9, light)
            urect(10, 14, 14, 14, shade)
            for x in (9, 14):
                urect(x, 10 if not blink else 11, x+1, 10 if not blink else 11, INK)
            urect(11, 12, 12, 12, light)
            urect(11, 13, 13, 13, PLUM)
            upper([(7, 7), (9, 5), (12, 4), (15, 4), (17, 6), (17, 9), (15, 8), (12, 7), (10, 8), (8, 10), (7, 10)], hair)
            urect(10, 5, 13, 5, shine)
        if person == 1:
            urect(6, 8, 7, 14, hair)
            urect(17, 8, 18, 14, hair)
            urect(17, 9, 17, 12, shine)
    if person == 2:
        upper([(6, 7), (7, 5), (10, 3), (15, 3), (18, 5), (19, 7), (17, 8), (7, 8)], INK)
        upper([(8, 6), (10, 4), (15, 4), (17, 6), (17, 7), (8, 7)], '#456e5e')
        urect(10, 5, 14, 5, '#78a289')
        urect(5 if side else 7, 8, 12 if side else 17, 8, '#2f4d45')
    return im


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    atlas = Image.new('RGBA', (10 * W, 12 * H))
    for who in range(3):
        for direction in range(4):
            row = (who * 4 + direction) * H
            for column in range(10):
                atlas.paste(figure(who, direction, None if column < 2 else column - 2, column == 1), (column * W, row))
    atlas.save(OUT / 'cast.png', optimize=True)
    figure(0, 0).save(OUT / 'crisostomo.png', optimize=True)


if __name__ == '__main__':
    main()
