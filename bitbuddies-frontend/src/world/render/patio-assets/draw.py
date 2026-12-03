"""Build the five original BitBuddies patio atlases with Pillow, on the 16 px tile grid.

The GPT-6.2 Astra studies in .runtime/previews/patios/referencias/desenhos.py
were drawn for the request for five alternatives to the parasol patio, using
identity/docs/design/ESCRITORIO.md. The V2-PATIOS artwork adapts the approaches
to their map entrances and replaces the stream with a closed koi pond, a stone
crossing and a dry return path. The entrance paving follows the street's
original lioz tile. No external textures or sprites are used.
"""
import math
import random
from pathlib import Path
from PIL import Image, ImageDraw, ImageFilter

ROOT = Path(__file__).parent
W, H = 256, 160
CLAY = ["#be7854", "#cf8b63", "#b26b4e", "#c3805b"]


def limestone_surface():
    """Mirror pavingTile() in identity/assets/workspace/concept/exterior/rua.js.

    All five patio origins align to the street's 32 x 16 world-space repeat.
    Keep the grout, slab alternation, highlights and lower edges in phase.
    """
    surface = Image.new("RGB", (W, H), "#b5ad96")
    d = ImageDraw.Draw(surface)
    for y in range(0, H, 8):
        row = (y // 8) % 2
        for col in range(-1, W // 16):
            x = col * 16 + row * 8
            color = "#cfc5a9" if (row + col) % 2 else "#d5cbb1"
            d.rectangle((x + 1, y + 1, x + 15, y + 7), color)
            d.line((x + 2, y + 1, x + 11, y + 1), fill="#e3d8ba")
            d.line((x + 9, y + 6, x + 14, y + 6), fill="#c6bca3")
    return surface


LIMESTONE = limestone_surface()


def pave(image, box):
    image.paste(LIMESTONE.crop(box), box)


def slab(d, box, palette, step=12, row=7):
    x, y, right, bottom = box
    r = random.Random(x + y)
    d.rectangle(box, "#807e6b")
    for j in range(y + 1, bottom, row):
        offset = step // 2 if ((j-y-1)//row) % 2 else 0
        for i in range(x + 1 - offset, right, step):
            left, end = max(x + 1, i), min(right - 1, i + step - 2)
            if left <= end:
                d.rectangle((left, j, end, min(bottom-1, j + row-2)), r.choice(palette))
    d.line((x, y, right, y), fill="#e1d7bc")


def foliage(d, x, y, radius, colors, seed):
    r = random.Random(seed)
    d.ellipse((x-radius, y-radius//2, x+radius, y+radius//2), colors[0])
    for _ in range(radius * 3):
        angle = r.random()*math.tau
        dist = r.random()**.5 * (radius-1)
        px, py = round(x+math.cos(angle)*dist), round(y+math.sin(angle)*dist*.47)
        d.rectangle((px-2,py-2,px+2,py+1), r.choice(colors))


def amphora(d, x, y, size=1, glaze=False):
    colors = ("#365d64","#689c98","#b9d1b3") if glaze else ("#884d3b","#bb7451","#e4a77a")
    def poly(points, color):
        d.polygon([(x+int(a*size),y+int(b*size)) for a,b in points],color)
    poly([(-4,-17),(4,-17),(3,-13),(7,-9),(6,-4),(3,0),(-3,0),(-6,-4),(-7,-9),(-3,-13)],colors[0])
    poly([(-3,-15),(2,-15),(2,-12),(5,-9),(3,-3),(-2,-2),(-5,-6),(-5,-10),(-2,-12)],colors[1])
    poly([(-4,-10),(-2,-11),(-3,-6),(-4,-6)],colors[2])
    d.line((x-4*size,y-17*size,x+4*size,y-17*size),fill=colors[2],width=2)


def vineyard(image, f):
    d = ImageDraw.Draw(image)
    pave(image, (112, 0, 144, 52))
    pave(image, (41, 51, 212, 125))
    pave(image, (112, 124, 144, H))
    for x in range(52,204,14):
        d.line((x,62,x+16,107),fill="#a79b7e",width=3)
    for x in [45,101,204]:
        for top, foot in [(21,76),(54,118)]:
            d.rectangle((x,top,x+5,foot),"#574939")
            d.rectangle((x+1,top,x+2,foot-2),"#ad8960")
            d.rectangle((x-2,foot-3,x+7,foot+1),"#a09980")
        d.line((x+4,62,x+16,54),fill="#7d664b",width=3)
    d.rectangle((41,18,213,23),"#86684a")
    for x in range(42,210,11):
        d.line((x,19,x+5,54),fill="#9a7850",width=4)
    d.rectangle((39,50,215,56),"#71563f")
    d.line((39,50,215,50),fill="#c29b6b",width=2)
    greens = ["#435f47","#57794f","#729351","#98a969","#b2b778"]
    for i,x in enumerate(range(44,211,8)):
        y = 24+round(5*math.sin(i*.72))
        foliage(d,x,y,10,greens,i+4)
        if i%4 != 2:
            shift = round(math.sin(f*math.pi/3+i)*1.5)
            foliage(d,x+shift,49+round(4*math.cos(i)),9,greens,i+89)
            if i%2 == 0:
                for dx,dy in [(0,0),(3,0),(1,3)]:
                    d.ellipse((x+dx,54+dy,x+dx+3,57+dy),"#72576b")
                d.point((x+1,55),"#c9a0ab")
    for x in [61,157]:
        d.rectangle((x,93,x+35,99),"#795b42")
        d.line((x,93,x+35,93),fill="#c9aa7a",width=2)
        for dx in [3,30]: d.rectangle((x+dx,100,x+dx+2,103),"#5d574b")
    amphora(d,28,117,1.1)


def pond_walk(image):
    # Both landings and entrances join the dry eastern path. The bends have
    # room for pedestrians following the map's cardinal 16 px grid.
    walk = Image.new("L", (W, H))
    outline = ImageDraw.Draw(walk)
    outline.polygon([(112, 0), (143, 0), (143, 12), (137, 23),
                     (121, 24), (112, 15)], fill=255)
    outline.polygon([(112, 122), (128, 120), (143, 122),
                     (143, H-1), (112, H-1)], fill=255)
    north_landing = [(126, 16), (115, 21), (100, 26), (89, 36), (86, 47)]
    dry_loop = [(128, 17), (143, 12), (170, 12), (192, 12), (204, 12),
                (210, 14), (215, 18), (217, 24), (221, 27), (227, 27),
                (231, 30), (233, 36), (235, 46), (236, 59), (236, 75),
                (235, 84), (231, 89), (225, 91), (219, 93), (217, 99),
                (214, 104), (209, 106), (203, 109), (201, 116), (197, 121),
                (189, 123), (164, 125), (142, 125), (121, 125), (111, 119)]
    for route, radius in [(north_landing, 6), (dry_loop, 8)]:
        outline.line(route, fill=255, width=2 * radius + 1)
        for x, y in route:
            outline.ellipse((x-radius, y-radius, x+radius, y+radius), fill=255)

    image.paste(LIMESTONE, (0, 0), walk)


def koi_pond(image, f):
    pond_walk(image)
    d = ImageDraw.Draw(image)
    bank = [(13, 61), (16, 54), (22, 49), (32, 46), (45, 45),
            (59, 47), (74, 52), (87, 57), (99, 60), (113, 59),
            (127, 55), (140, 47), (153, 38), (165, 33), (179, 30),
            (194, 31), (206, 35), (215, 41), (222, 50), (225, 59),
            (224, 69), (219, 77), (211, 82), (198, 85), (187, 84),
            (175, 85), (164, 90), (152, 100), (138, 107), (124, 112),
            (107, 114), (92, 113), (78, 110), (64, 104), (52, 94),
            (42, 87), (30, 82), (20, 77), (14, 70)]
    shore = Image.new("L", (W, H))
    ImageDraw.Draw(shore).polygon(bank, 255)
    water = shore.filter(ImageFilter.MinFilter(7))
    deep = water.filter(ImageFilter.MinFilter(7))
    for mask, color in [(shore, "#92957c"), (water, "#78a59b"),
                        (water.filter(ImageFilter.MinFilter(3)), "#699b98"),
                        (deep, "#5b9294")]:
        image.paste(color, (0, 0, W, H), mask)

    ripples = random.Random(44)
    for _ in range(430):
        x, y = ripples.randrange(12, 224), ripples.randrange(31, 113)
        length = ripples.randrange(2, 9)
        color = ripples.choice(["#629b9b", "#6fa9a3", "#518784"])
        shift = round(math.sin(f * math.pi / 3 + y) * 2) if y % 4 == 0 else 0
        if deep.getpixel((x + shift, y)) and deep.getpixel((x + length + shift, y)):
            d.line((x + shift, y, x + length + shift, y), fill=color)

    for x, y, width in [(15, 67, 4), (19, 72, 2), (36, 46, 3),
                        (77, 109, 4), (83, 111, 2), (173, 86, 3),
                        (177, 85, 2), (220, 48, 3)]:
        d.ellipse((x-width, y-1, x+width, y+2), "#7b8575")
        d.ellipse((x-width, y-2, x+width-1, y), "#aaa58a")
    for x, y, width in [(35, 57, 4), (42, 55, 3), (200, 66, 4), (193, 69, 3)]:
        d.ellipse((x-width, y-1, x+width, y+2), "#4e8174")
        d.pieslice((x-width, y-2, x+width, y+1), 35, 335, fill="#8da77b")
        d.line((x-width+1, y-1, x-1, y-1), fill="#aabe8d")

    for x, y, phase, facing in [(45, 68, 0, 1), (138, 79, 2, -1), (188, 54, 4, 1)]:
        angle = (phase + f) * math.pi / 3
        x += round(5 * math.sin(angle))
        y += round(2 * math.cos(angle))
        tail = round(1.5 * math.sin(angle))
        d.ellipse((x - 4, y - 2, x + 4, y + 2), "#dfbd91")
        d.polygon([(x - 3*facing, y), (x - 7*facing, y - 2 + tail),
                   (x - 7*facing, y + 2 + tail)], "#c78057")
        d.rectangle((x - 1, y - 2, x + 1, y), "#c8784d")
        d.point((x + 3*facing, y - 1), "#f2d6a8")

    for x, y in [(53, 49), (62, 101), (151, 99), (208, 84), (168, 34), (22, 78)]:
        for k in range(5):
            height = ripples.randrange(6, 12)
            tip = x + k - 2 + k % 4
            d.line((x + k, y, tip, y - height),
                   fill=ripples.choice(["#5d794e", "#83975b"]), width=2)
            if k % 3 == 0:
                d.line((tip, y - height - 2, tip, y - height + 1), fill="#875f42", width=2)

    # Stone faces overlap the paved landings at both ends of the crossing.
    stones = [(86, 47), (89, 59), (93, 71), (97, 83), (101, 95), (106, 107), (111, 119)]
    for i, (x, y) in enumerate(stones):
        width = 8 + i % 2
        face = [(x-width, y-1), (x-width+3, y-4), (x+2, y-4),
                (x+width-1, y-2), (x+width, y+1), (x+4, y+3), (x-4, y+3)]
        d.polygon([(a, b+2) for a, b in face], "#737e71")
        d.polygon(face, ["#cfcaac", "#c5c2a8", "#d4cbad"][i%3])
        d.line((x-width+4, y-3, x+2, y-3), fill="#e1d9bf")


def pottery(image, f):
    d = ImageDraw.Draw(image)
    pave(image, (112, 0, 144, 52))
    pave(image, (112, 123, 144, H))
    slab(d,(26,52,174,128),CLAY,12,6)
    # Domed kiln with an arched opening and a brick chimney.
    d.rectangle((53,23,65,57),"#92634d");d.rectangle((51,21,66,24),"#ca9170")
    for k in [29,35,41]: d.line((54,k,64,k),fill="#b57f60")
    d.ellipse((33,39,95,96),"#95583e")
    d.pieslice((33,38,95,99),180,360,fill="#cb8a5f")
    for y,width in [(49,40),(56,51),(64,56)]:
        d.line((64-width//2,y,64+width//2,y),fill="#ad734f")
        for x in range(52+(y%3)*3,82,12): d.line((x,y-4,x,y),fill="#ad734f")
    d.rectangle((33,69,95,92),"#a96949")
    d.ellipse((48,57,79,86),"#e0a270")
    d.rectangle((48,71,79,91),"#e0a270")
    d.ellipse((52,62,75,85),"#4c3b38")
    d.rectangle((52,74,75,90),"#4c3b38")
    for i,x in enumerate([55,61,67,71]):
        d.polygon([(x-2,86),(x+1,77-(f+i)%4),(x+4,86)],"#e79655")
    d.rectangle((30,91,97,96),"#93634b")
    d.line((31,90,96,90),fill="#efbc85",width=2)
    for i in range(3):
        y=17-i*7-f//2;x=58+round(3*math.sin((f+i)*math.pi/3))
        d.line((x,y,x+4+i,y),fill="#b7baaa",width=2)
    for x in [134,212]: d.rectangle((x,42,x+4,105),"#6e563f")
    for y in [58,82,103]:
        d.rectangle((130,y,218,y+4),"#775b43")
        d.line((131,y,217,y),fill="#c39b6e",width=2)
        for k,x in enumerate([142,159,179,200]):
            amphora(d,x,y-1,.64+((k+y)%3)*.14,(k+y)%3==0)
    d.ellipse((46,110,72,123),"#736453");d.ellipse((45,106,73,118),"#c4b197")
    amphora(d,59,110,.65)
    for x,y in [(184,122),(199,127),(211,117)]: amphora(d,x,y,.9)


def chessman(d,x,y,kind,white):
    dark,base,light=("#8a877c","#e5d8b7","#fff0cb") if white else ("#343f48","#515f68","#7b8b8c")
    d.ellipse((x-6,y-2,x+7,y+2),"#887f71")
    d.polygon([(x-5,y),(x-5,y-3),(x-2,y-5),(x-1,y-10),(x+2,y-10),(x+3,y-5),(x+5,y-3),(x+5,y)],dark)
    d.line((x-4,y-2,x+4,y-2),fill=base,width=2)
    if kind=="tower":
        d.rectangle((x-4,y-14,x+4,y-9),base)
        for i in [-4,0,3]:d.rectangle((x+i,y-16,x+i+1,y-13),light)
    elif kind=="knight":
        d.polygon([(x-3,y-8),(x-1,y-13),(x-5,y-12),(x-5,y-15),(x-1,y-18),(x+2,y-19),(x+4,y-13),(x+3,y-8)],base)
        d.point((x-1,y-15),dark)
    else:
        d.ellipse((x-3,y-15,x+3,y-9),base)
        d.point((x-1,y-14),light)
    d.line((x-2,y-7,x-2,y-5),fill=light)


def square(image, f, playing=False):
    d = ImageDraw.Draw(image)
    pave(image, (112, 132, 144, H))
    pave(image, (112, 0, 144, 31))
    pave(image, (96, 22, 144, 31))
    pave(image, (36, 30, 209, 136))
    d.rectangle((43,33,179,131),"#595950")
    d.rectangle((46,35,176,129),"#c1a678")
    for row in range(8):
        for col in range(8):
            x,y=48+col*16,38+row*11
            d.rectangle((x,y,x+15,y+10),["#e0d4ae","#788782"][(col+row)%2])
    for col,row,kind,white in [(1,1,"tower",False),(4,1,"pawn",False),(6,2,"knight",False),(2,3,"pawn",False),(4,4,"pawn",True),(1,6,"knight",True),(5,6,"tower",True),(7,6,"pawn",True)]:
        y = 47 + row * 11
        if playing and (col, row) == (4, 4):
            y -= (0, 5, 11, 11, 11, 11)[f]  # e4-e5
        if playing and (col, row) == (2, 3):
            y += (0, 0, 0, 5, 11, 11)[f]  # c5-c4
        chessman(d,56+col*16,y,kind,white)
    # Garden clock with an enamel face and a moving pendulum.
    d.rectangle((190,69,201,101),"#695b48");d.rectangle((192,71,199,92),"#394a49")
    tip=195+round(3*math.sin(f*math.pi/3))
    d.line((195,72,tip,86),fill="#dbbd7d")
    d.ellipse((tip-2,84,tip+2,88),"#e0b267")
    d.ellipse((185,49,206,71),"#625946");d.ellipse((188,52,203,68),"#f3e5c4")
    d.line((191,56,196,60,200,58),fill="#435255",width=2)
    for x,y in [(196,53),(189,60),(202,60),(196,67)]: d.point((x,y),"#5f6255")
    for x,y in [(24,43),(219,118)]:
        amphora(d,x,y+11,1)
        foliage(d,x,y-6,11,["#3f6453","#5c8061","#84a06e"],x)


def astronomy(image, f):
    d = ImageDraw.Draw(image)
    cx,cy=124,87
    pave(image, (112, 125, 144, H))
    pave(image, (112, 0, 144, 52))
    for rx,ry,color in [(85,47,"#697477"),(84,45,"#a9aaa0"),(79,40,"#586b77"),(76,38,"#344856")]:
        d.ellipse((cx-rx,cy-ry,cx+rx,cy+ry),color)
    for i in range(32):
        a=i*math.tau/32
        x,y=round(cx+72*math.cos(a)),round(cy+35*math.sin(a))
        d.line((x,y,round(cx+68*math.cos(a)),round(cy+33*math.sin(a))),fill="#cbb786",width=2)
    for i in range(8):
        a=i*math.tau/8
        tip=(cx+round(61*math.cos(a)),cy+round(29*math.sin(a)))
        wing=(cx+round(10*math.cos(a+.6)),cy+round(6*math.sin(a+.6)))
        d.polygon([(cx,cy),tip,wing],"#c5ae79")
        wing=(cx+round(10*math.cos(a-.6)),cy+round(6*math.sin(a-.6)))
        d.polygon([(cx,cy),tip,wing],"#85918d")
    for end in [(106,101),(142,102),(123,91)]:
        d.line((123,62,*end),fill="#443f38",width=5)
        d.line((122,62,end[0]-1,end[1]-1),fill="#bb925b",width=2)
    d.ellipse((117,56,129,68),"#a78954")
    d.line((103,70,146,40),fill="#333e48",width=11)
    d.line((106,67,144,41),fill="#5d8494",width=8)
    d.line((107,64,143,39),fill="#92b6bc",width=2)
    for x,y in [(110,65),(133,49),(145,41)]:
        d.line((x-3,y-5,x+4,y+5),fill="#ccb074",width=3)
    d.line((143,35,150,44),fill="#a2dcdf",width=3)
    # Star chart on a stand with a brass alidade.
    d.rectangle((201,79,204,104),"#665b48")
    d.polygon([(188,64),(214,64),(219,82),(191,82)],"#ad9269")
    d.polygon([(190,65),(212,65),(216,79),(193,79)],"#344957")
    points=[(194,74),(199,69),(204,72),(211,67)]
    d.line(points,fill="#8d9f9e")
    for x,y in points:d.rectangle((x,y,x+1,y+1),"#e3cf9b")
    for x,y in [(40,100),(175,120)]:
        d.rectangle((x-2,y-8,x+2,y),"#545b5a")
        d.rectangle((x-3,y-12,x+3,y-8),"#7d7564")
        d.rectangle((x-2,y-11,x+2,y-9),["#f2ca84","#ffdda1","#ffe4b2","#fada98","#f2ca84","#dfb978"][f])


def export_sheet(painter, filename, **options):
    sheet = Image.new("RGBA", (W * 6, H))
    for frame in range(6):
        image = Image.new("RGBA", (W, H))
        painter(image, frame, **options)
        sheet.paste(image, (W * frame, 0))
    sheet.save(ROOT / filename, optimize=True)


if __name__ == "__main__":
    for index, painter in enumerate([vineyard, koi_pond, pottery, square, astronomy]):
        export_sheet(painter, f"patio-{index}.png")
    export_sheet(square, "patio-3-play.png", playing=True)
