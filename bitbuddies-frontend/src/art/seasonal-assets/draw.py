"""Original BitBuddies seasonal decorations by GPT-6.2 Astra.

Six workshop props, each with a resting pose and a subtle animation. Draw all
coordinates on the native pixel grid. Run this script with Python and Pillow.
"""
import json
from pathlib import Path

from PIL import Image, ImageDraw


OUT = Path(__file__).resolve().parent
WIDTH, HEIGHT = 40, 64
FRAMES = 8

# Inks of the same material under the sun and under the blue light of the office.
RAMPS = {
    "ink": ("#203643", "#101e2b"),
    "steel0": ("#304a5b", "#24384b"),
    "steel1": ("#526e77", "#3a596b"),
    "steel2": ("#8ea4a0", "#788f99"),
    "steel3": ("#d1d2b9", "#afc6ca"),
    "oak0": ("#69473b", "#453840"),
    "oak1": ("#a16e4c", "#745646"),
    "oak2": ("#cd996b", "#a48260"),
    "hemp0": ("#76523e", "#504043"),
    "hemp1": ("#af885c", "#82684e"),
    "hemp2": ("#d9b77f", "#b19b73"),
    "hemp3": ("#f1dbac", "#d9c698"),
    "pine0": ("#214943", "#213c41"),
    "pine1": ("#306857", "#2e5550"),
    "pine2": ("#47846c", "#3c7162"),
    "pine3": ("#72a488", "#608d7b"),
    "pine4": ("#9ab99a", "#83a994"),
    "red0": ("#6d3941", "#503342"),
    "red1": ("#a34842", "#843f44"),
    "red2": ("#c96650", "#b0564c"),
    "red3": ("#e18a66", "#cb7c64"),
    "ivory0": ("#728e92", "#506e80"),
    "ivory1": ("#9fafaa", "#799296"),
    "ivory2": ("#d2cdb5", "#a3b3af"),
    "ivory3": ("#eee5c8", "#ccd2bf"),
    "ivory4": ("#fff5df", "#e4e9d7"),
    "amber0": ("#925737", "#854535"),
    "amber1": ("#c77336", "#b25d34"),
    "amber2": ("#e49a46", "#db8741"),
    "amber3": ("#f4bc60", "#f6b653"),
    "lamp": ("#ffd16d", "#f6c660"),
    "glint": ("#fff1bf", "#fff0b7"),
    "plum0": ("#463e53", "#3b3449"),
    "plum1": ("#68556a", "#5b4e65"),
    "plum2": ("#947684", "#816d85"),
    "plum3": ("#b49a9c", "#a795ab"),
}


class Sprite:
    def __init__(self, theme):
        self.image = Image.new("RGBA", (WIDTH, HEIGHT))
        self.draw = ImageDraw.Draw(self.image)
        self.palette = {key: values[theme == "night"] for key, values in RAMPS.items()}
        self.night = theme == "night"

    def poly(self, points, colour):
        self.draw.polygon(points, fill=self.palette[colour])

    def line(self, points, colour, width=1):
        self.draw.line(points, fill=self.palette[colour], width=width)

    def box(self, bounds, colour):
        self.draw.rectangle(bounds, fill=self.palette[colour])

    def oval(self, bounds, colour):
        self.draw.ellipse(bounds, fill=self.palette[colour])

    def dot(self, x, y, colour):
        self.draw.point((x, y), fill=self.palette[colour])

    def shadow(self, x, half):
        self.draw.ellipse((x-half, 57, x+half, 61), fill=(24, 33, 42, 63))
        self.draw.ellipse((x-half+3, 58, x+half-2, 60), fill=(22, 31, 36, 90))


def glass_bead(s, x, y, light):
    s.line([(x, y-2), (x, y-1)], "hemp1")
    s.oval((x-2, y-1, x+2, y+3), "red0")
    s.oval((x-1, y-1, x+1, y+2), "red2")
    s.line([(x-1, y), (x, y-1)], "red3")
    s.dot(x-1, y, "glint" if light else "ivory2")
    s.dot(x+1, y+1, "red1")


def tree(s, f):
    # A small cross pole crosses the three tarp skirts waxed.
    s.shadow(20, 13)
    s.poly([(17,47),(23,46),(23,54),(29,56),(30,59),(26,60),(20,57),
            (13,60),(10,58),(15,54),(17,53)], "ink")
    s.poly([(19,46),(22,47),(21,55),(28,57),(28,58),(21,56),
            (18,56),(12,58),(13,56),(18,53)], "oak1")
    s.line([(14,56),(18,54),(18,49)], "oak2")
    s.box((19,49,22,51), "hemp2")
    s.line([(20,15),(20,48)], "oak0", 3)

    def panel(tip, left, right, split, low):
        x,y = tip
        lx,ly = left
        rx,ry = right
        sx,sy = split
        s.poly([(x-1,y),(x+1,y),(rx-1,ry-4),(rx,ry-1),(rx,ry+1),
                (sx+1,low),(sx-4,low),(lx,ly+1),(lx,ly-1),(lx+3,ly-3)], "ink")
        s.poly([(x,y+1),(rx-1,ry),(sx,low-1),(lx+1,ly)], "pine1")
        s.poly([(x,y+1),(sx,sy),(lx+1,ly),(lx+4,ly-3)], "pine2")
        s.poly([(x,y+3),(x-2,y+9),(lx+4,ly-2),(lx+2,ly-1)], "pine3")
        s.poly([(x+1,y+4),(rx-2,ry-1),(sx+3,sy+1)], "pine0")
        s.line([(lx+1,ly),(sx-1,sy+1),(rx-1,ry)], "pine3")
        s.line([(sx-1,sy+1),(sx+4,sy+1)], "pine4")
        s.dot(rx-1,ry, "hemp2")

    panel((20,29), (3,47), (35,46), (18,49), 51)
    panel((20,21), (7,37), (31,37), (19,40), 42)
    panel((20,14), (11,28), (28,28), (19,30), 32)
    # Pending cable attached to the ends of the beams.
    s.line([(8,37),(12,40),(18,43),(24,43),(30,40)], "hemp0")
    s.line([(10,38),(15,41),(20,42),(24,42),(29,40)], "hemp2")
    for i,(x,y) in enumerate([(14,29),(24,33),(10,40),(23,44),(30,40)]):
        glass_bead(s,x,y,(f + i*2) % 8 in (1,2))
    # Brass star with the glare engraved on the left face.
    s.poly([(20,8),(21,11),(25,12),(22,14),(23,17),(20,15),(17,17),
            (18,14),(15,12),(19,11)], "hemp0")
    s.poly([(20,9),(21,12),(24,12),(21,14),(22,16),(20,14),(18,16),
            (19,13),(17,12),(19,12)], "lamp")
    s.line([(20,10),(20,12),(18,12)], "glint")
    s.dot(21,13,"amber2")
    lamps = [(17,26),(25,37),(15,46)]
    for i,(x,y) in enumerate(lamps):
        phase = (f+i*3) % 8
        filament = ("lamp","glint","glint","lamp","amber3","amber2","amber1","amber2")
        rim = ("amber2","amber3","lamp","amber3","amber2","amber1","amber1","amber2")
        s.dot(x,y-1,"hemp1")
        s.box((x-1,y,x,y+1), rim[phase])
        s.dot(x-1,y,filament[phase])
        if s.night and phase in (1,2):
            s.dot(x+1,y, "amber2")


def gift(s, f):
    s.shadow(20, 12)
    # Low box, fabric cover and a cord that goes around the packaging.
    s.poly([(7,47),(12,43),(27,43),(32,46),(32,56),(27,60),
            (11,60),(7,57)], "ink")
    s.poly([(8,47),(12,44),(27,44),(30,46),(26,50),(12,50)], "red3")
    s.poly([(8,48),(12,50),(26,50),(26,58),(12,58),(8,56)], "red2")
    s.poly([(26,50),(31,46),(31,55),(27,58)], "red1")
    s.line([(9,52),(12,54),(26,54),(30,51)], "red0")
    s.line([(12,55),(25,55)], "red3")
    s.line([(10,48),(13,50),(26,50),(30,47)], "red0")
    s.line([(12,51),(25,51)], "red3")
    s.poly([(21,44),(24,44),(20,50),(17,50)], "hemp3")
    s.poly([(17,50),(20,50),(20,59),(17,59)], "hemp1")
    s.box((17,51,18,58),"hemp2")
    s.line([(11,45),(14,45),(28,48)],"hemp1")
    s.line([(12,45),(17,45),(28,47)],"hemp3")
    # Two hollow ties around the central knot, with a free whip.
    s.line([(19,46),(14,45),(12,43),(12,40),(15,40),(18,43),(19,46),
            (22,42),(25,41),(27,42),(26,45),(21,46)], "hemp0", 2)
    s.line([(18,45),(14,44),(13,42),(13,40),(15,41),(18,44)], "hemp3")
    s.line([(20,45),(23,42),(26,42),(26,43),(24,45)], "hemp2")
    s.box((18,44,21,47),"hemp0")
    s.box((19,44,20,46),"hemp3")
    sx = (0,1,1,2,1,0,-1,-1)[f]
    dy = (0,0,-1,-1,-1,0,1,0)[f]
    twist = (0,0,1,1,0,-1,-1,0)[f]
    s.line([(21,46),(24,48),(24+sx,50+dy)], "hemp0")
    s.poly([(24+sx,49+dy),(26+sx,50+dy),(27+sx+twist,53+dy),
            (25+sx+twist,55+dy),(22+sx,52+dy)],"hemp0")
    s.poly([(24+sx,50+dy),(25+sx,50+dy),(26+sx+twist,53+dy),
            (25+sx+twist,54+dy),(23+sx,52+dy)], "ivory3")
    s.dot(24+sx,51+dy,"red1")
    s.line([(12,56),(14,56)], "red3")


def pumpkin(s, f):
    s.shadow(20, 13)
    # Glass lantern blown between two plate shoes.
    s.oval((12,55,29,60), "ink")
    s.box((14,56,27,58),"steel1")
    s.line([(14,58),(17,59),(24,59)],"steel0")
    s.line([(11,46),(11,39),(14,35),(18,33),(22,33),(26,36),(28,41),(28,45)],
           "ink",2)
    s.line([(11,42),(12,38),(15,35),(19,33),(22,33)], "steel2")
    s.line([(22,34),(25,36),(27,39)], "steel1")
    s.poly([(8,47),(10,43),(14,41),(19,41),(21,42),(24,41),
            (29,42),(32,45),(33,48),(33,53),(30,56),(27,58),
            (14,58),(10,56),(7,53),(7,48)],"ink")
    s.oval((8,43,20,56),"amber0")
    s.oval((9,43,19,54),"amber1")
    s.oval((23,43,32,56),"amber0")
    s.oval((23,43,31,54),"amber1")
    s.oval((12,42,24,57),"amber1")
    s.oval((13,43,22,55),"amber2")
    s.oval((21,43,29,56),"amber1")
    s.oval((17,42,25,57),"amber2")
    s.line([(11,46),(10,50),(10,52)],"amber2")
    s.line([(15,44),(14,46)],"amber3")
    s.line([(20,44),(19,46)],"glint")
    s.line([(26,45),(27,47)],"amber3")
    s.line([(13,55),(15,56),(17,56)],"amber0")
    s.line([(22,56),(25,56)],"amber0")
    for x,y in [(10,43),(29,43)]:
        s.box((x,y,x+1,y+2),"steel0")
        s.dot(x,y,"steel2")
    # Little neck with a twisted chimney, like the pumpkin stalk.
    s.oval((16,40,24,43),"hemp0")
    s.poly([(18,40),(19,37),(22,36),(24,37),(22,38),(21,41)],"pine0")
    s.line([(19,39),(20,37),(22,37)],"pine3")
    # The applied mask leaves light on the eyes and mouth. The frame is static.
    s.poly([(16,46),(17,50),(12,50)],"red0")
    s.poly([(24,46),(28,50),(23,50)],"red0")
    s.poly([(12,52),(16,53),(19,53),(20,52),(23,53),(28,51),
            (26,54),(23,55),(17,55),(14,54)],"red0")
    flame = ("amber3","lamp","lamp","glint","lamp","amber3","amber2","amber2")[f]
    if s.night:
        flame = ("lamp","lamp","glint","glint","glint","lamp","amber3","amber3")[f]
    s.line([(14,49),(16,49)],flame)
    s.dot(16,48,flame)
    s.line([(24,49),(26,49)],flame)
    s.dot(24,48,flame)
    s.line([(15,53),(17,54),(19,54)],flame)
    s.line([(21,54),(24,54),(26,53)],flame)
    pos = (0,0,1,2,2,1,0,-1)[f]
    s.dot(20+pos,46,"lamp" if s.night else "amber3")
    wick = (1,2,3,2,1,1,0,1)[f]
    if wick:
        s.line([(20+pos,50),(20+pos,51-wick)],"amber3")


def ghost(s, f):
    s.shadow(20, 12)
    # A stand in L can be seen in the opening under the cloth and on the right.
    s.poly([(22,54),(27,54),(32,56),(32,58),(28,60),(18,60),(16,58),
            (17,56)],"ink")
    s.poly([(23,55),(27,55),(30,56),(27,58),(18,58),(18,57)],"steel1")
    s.line([(19,57),(23,56),(27,56)],"steel2")
    s.poly([(26,32),(29,31),(29,55),(27,57),(26,56)], "ink")
    s.box((27,33,28,54),"oak1")
    s.line([(27,37),(27,51)],"oak2")
    s.line([(27,40),(21,34)],"oak0",2)
    s.line([(27,38),(23,34)],"oak2")
    s.poly([(15,31),(26,29),(30,30),(29,33),(16,35)],"ink")
    s.poly([(16,32),(26,30),(28,30),(26,32),(16,34)],"oak1")
    s.line([(18,32),(25,31)],"oak2")
    s.box((26,31,28,33),"steel0")
    s.dot(27,31,"steel3")
    s.line([(17,33),(17,37)],"hemp0",2)
    s.dot(17,34,"hemp2")

    # Displacement by height measured from the cord. The top is still stuck.
    mid = (0,0,1,1,0,0,-1,-1)[f]
    hem = (0,1,2,2,1,-1,-2,-1)[f]
    lift = (0,0,-1,-1,0,0,1,1)[f]
    left_lift = (0,0,0,-1,-1,-1,0,1)[f]
    def cloth(points):
        def shift(x,y):
            bend = mid if 39 <= y < 46 else 0
            if y >= 46:
                bend = round(mid + (hem-mid) * min(1,(y-45)/6))
            rise = (lift if x >= 20 else left_lift if x<=13 else 0) if y>=51 else 0
            return (x+bend,y+rise)
        return [shift(x,y) for x,y in points]
    def piece(points, tint):
        s.poly(cloth(points), tint)

    piece([(17,35),(20,36),(22,38),(23,42),(24,44),(26,45),(25,48),
           (23,48),(24,52),(25,54),(23,55),(20,53),(18,56),(15,55),
           (13,53),(11,55),(8,55),(9,52),(9,49),(6,50),(5,48),(8,45),
           (10,43),(11,40),(13,37)],"ink")
    piece([(17,36),(20,37),(21,39),(22,43),(25,46),(23,47),(21,46),
           (22,50),(24,54),(20,52),(17,55),(14,53),(13,51),(10,54),
           (9,54),(11,47),(7,49),(6,48),(10,44),(12,40),(14,37)],"ivory1")
    piece([(16,37),(19,37),(20,39),(19,43),(18,46),(19,50),(19,52),
           (17,54),(15,52),(14,47),(13,46),(11,51),(11,47),(8,48),
           (10,45),(12,43),(13,39)],"ivory3")
    piece([(15,37),(17,37),(15,40),(14,43),(11,44),(12,41)],"ivory4")
    piece([(20,38),(22,42),(23,45),(22,46),(20,43)],"ivory2")
    piece([(20,45),(21,47),(21,50),(23,53),(21,52),(19,50)],"ivory0")
    s.line(cloth([(14,48),(15,51),(16,52)]),"ivory2")
    s.line(cloth([(10,53),(11,52)]),"ivory4")
    s.line(cloth([(14,41),(14,43)]),"ink",2)
    s.line(cloth([(19,41),(19,43)]),"ink",2)
    s.line(cloth([(16,45),(17,45)]),"ivory0")
    s.dot(17,36,"hemp2")


def wall_pin(s,y):
    s.box((19,y,21,y+1),"ink")
    s.dot(20,y,"steel3")
    s.dot(21,y+1,"steel1")


def wreath(s, f):
    wall_pin(s,34)
    s.line([(19,35),(17,38)],"hemp0")
    s.line([(20,35),(23,38)],"hemp1")
    # Wired cable with legible twist and a real hole through the rim.
    s.oval((8,37,32,58),"ink")
    s.oval((9,38,31,57),"hemp0")
    s.oval((10,38,30,56),"hemp2")
    s.oval((12,40,29,55),"hemp1")
    s.oval((13,41,27,54),"hemp0")
    s.oval((14,42,26,53),"ink")
    s.draw.ellipse((15,43,25,52),fill=(0,0,0,0))
    wraps = [
        [(13,39),(15,40),(16,41)],[(18,38),(20,39),(21,41)],
        [(24,38),(25,40),(25,41)],[(28,41),(27,43),(27,44)],
        [(30,45),(28,46),(27,48)],[(30,50),(27,51),(27,52)],
        [(27,54),(24,54),(23,54)],[(21,56),(20,55),(20,54)],
        [(16,56),(15,54),(15,53)],[(11,53),(13,51),(14,50)],
        [(10,48),(12,46),(13,46)],[(10,44),(12,43),(14,43)]]
    for path in wraps:
        s.line(path,"hemp0")
        x,y = path[0]
        s.dot(x,y-1,"hemp3")
    # Small grinding on the knot, oriented by the bow, with buoy glass.
    s.poly([(8,50),(7,45),(9,46),(9,40),(12,42),(13,38),(16,37),
            (15,41),(20,39),(18,43),(14,44),(15,46),(11,46)],"pine0")
    s.poly([(9,47),(10,41),(11,44),(14,39),(13,43),(17,41),(14,44),
            (11,45)],"pine2")
    s.line([(10,47),(12,43),(15,40)],"pine3")
    s.poly([(27,52),(31,50),(32,46),(30,48),(30,44),(27,46),(27,49),
            (24,49),(24,52)],"pine0")
    s.line([(26,51),(29,48),(30,46)],"pine3")
    glass_bead(s,10,47, f in (0,1))
    glass_bead(s,14,44, f in (4,5))
    dx = (0,1,2,2,1,0,-1,-1)[f]
    dy = (0,0,-1,-1,0,0,0,0)[f]
    # A rusty bow holds the whips and the bell hangs from the same knot.
    s.poly([(16,53),(19,54),(17+dx,59+dy),(15+dx,58+dy),
            (13+dx,60+dy),(14+dx,56)],"red0")
    s.line([(17,54),(15+dx,58+dy)],"red2",2)
    s.poly([(18,53),(21,53),(23+dx,56),(24+dx,58),
            (21+dx,57),(20+dx,59),(19+dx,56)],"red0")
    s.line([(20,54),(21+dx,56)],"red2")
    s.poly([(12,51),(16,51),(18,53),(19,51),(23,50),(23,53),(20,55),
            (16,55),(13,55)],"red0")
    s.line([(13,52),(15,52),(17,54)],"red3")
    s.line([(19,53),(21,52),(22,52)],"red2")
    s.box((17,52,19,54),"red1")
    s.dot(18,52,"red3")
    # The heavy bell takes a phase to track the motion of the tapes.
    bx = 19 + (0,0,1,2,2,1,0,-1)[f]
    s.line([(19,55),(bx,57)],"hemp2")
    s.box((bx-1,57,bx+1,59),"amber0")
    s.box((bx-2,59,bx+2,60),"amber1")
    s.line([(bx-1,58),(bx-1,59),(bx-2,59)],"lamp")
    s.dot(bx,61,"hemp0")


def bat(s, f):
    wall_pin(s,39)
    # Strips and a small spindle unite the plates, the moors stay in the body.
    s.line([(19,40),(17,46)],"steel1")
    s.line([(21,40),(23,46)],"steel2")
    tip = (0,-1,-2,-2,-1,0,1,1)[f]
    fold = (0,0,1,2,2,1,1,0)[f]
    def wing(right):
        def shape(coords):
            result = []
            for x,y in coords:
                w = max(0,(17-x)/14)
                xx = x + round(fold*w)
                yy = y + round(tip*w)
                result.append((40-xx if right else xx,yy))
            return result
        def plane(coords, tint):
            s.poly(shape(coords),tint)
        def seam(coords, tint):
            s.line(shape(coords),tint)
        plane([(18,48),(16,47),(13,45),(10,43),(8,43),(8,45),
               (5,44),(2,42),(3,47),(4,51),(6,54),(7,52),(9,52),
               (11,53),(12,55),(14,53),(15,53),(17,55),(19,52)],"ink")
        plane([(17,49),(12,46),(9,44),(9,46),(4,44),(5,50),(6,52),
               (8,50),(11,51),(12,53),(14,51),(17,53)],"plum1")
        plane([(16,49),(10,45),(11,47),(12,51),(14,50)],"plum2")
        plane([(10,47),(5,45),(6,50),(7,50),(9,49),(11,51)],"steel1")
        plane([(16,50),(14,51),(17,53)],"plum0")
        seam([(4,44),(8,46),(9,45)],"steel3")
        seam([(10,45),(13,47),(16,48)],"plum3")
        seam([(9,46),(10,48),(12,52)],"plum0")
        seam([(5,46),(6,48)],"steel2")
    wing(False)
    wing(True)
    s.poly([(16,44),(18,45),(19,47),(21,47),(23,44),(24,44),(24,49),
            (23,51),(24,53),(21,56),(20,58),(18,56),(16,54),(17,51),
            (16,49)],"ink")
    s.poly([(17,46),(19,48),(21,48),(23,46),(23,49),(21,51),(18,50),
            (17,49)],"plum1")
    s.line([(17,46),(18,47)],"plum3")
    s.line([(23,46),(22,48)],"plum2")
    s.poly([(18,51),(21,52),(22,51),(21,54),(20,56),(18,54)],"plum0")
    s.line([(18,52),(20,53),(20,55)],"plum2")
    s.dot(18,49,"lamp")
    s.dot(22,49,"lamp")
    s.dot(20,51,"steel1")
    s.dot(16,50,"hemp2")
    s.dot(24,50,"hemp2")


PIECES = {
    "tree": (tree, "Christmas tree",
             "Three green canvas tiers on a wooden mast, with glass floats and a brass star.",
             "Small lights turn on in sequence along the spars.", None),
    "gift": (gift, "Gift",
             "A box wrapped in blue canvas with a hemp cord and paper tag.",
             "The tag swings at the end of the bow.", None),
    "pumpkin": (pumpkin, "Pumpkin",
             "A ribbed amber glass lantern with a wire handle and a sheet-metal face.",
             "The flame flickers behind the cutouts for the eyes and mouth.", None),
    "ghost": (ghost, "Ghost",
             "An unbleached cloth hangs from a wooden support on an iron base.",
             "The hem sways beneath the cord.", None),
    "wreath": (wreath, "Wreath",
             "A braided rope ring with foliage, glass floats and a brass bell.",
             "The ribbon ends and bell sway below the ring.", {"x":20,"y":34}),
    "bat": (bat, "Bat",
             "Enameled metal wings with brass rivets hang from two cords.",
             "The wings open and fold against the body.", {"x":20,"y":39}),
}


def render():
    manifest = {
        "frameWidth":WIDTH, "frameHeight":HEIGHT, "frames":FRAMES, "frameMs":220,
        "anchor":{"x":20,"y":60}, "pieces":{},
    }
    for kind,(paint,name,material,motion,mount) in PIECES.items():
        meta = {"name":name, "material":material, "motion":motion,
                "surface":"wall" if mount else "floor", "mount":mount, "sheets":{}}
        for theme in ("day","night"):
            sheet = Image.new("RGBA",(WIDTH*FRAMES,HEIGHT))
            for frame in range(FRAMES):
                sprite = Sprite(theme)
                paint(sprite,frame)
                sheet.paste(sprite.image,(WIDTH*frame,0))
            filename = f"{kind}-{theme}.png"
            sheet.save(OUT/filename,optimize=True)
            meta["sheets"][theme] = filename
        manifest["pieces"][kind] = meta
    (OUT/"manifest.json").write_text(json.dumps(manifest,ensure_ascii=False,indent=2)+"\n",
                                     encoding="utf-8")


if __name__ == "__main__":
    render()

