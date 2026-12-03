"""Casal da TV do BitBuddies, desenhado na grelha a partir do retrato de Conta a Dois.

Fonte visual: conta-a-dois/src/assets/entrada/retrato-a-dois.jpeg.
Executar com Python e Pillow. O primeiro fotograma mostra a pose em repouso.
"""

from pathlib import Path

from PIL import Image, ImageColor


PALETTE = {
    "I": "#141923",  # contorno, aros, couro
    "D": "#2a3036",  # cabelo e pano escuro
    "G": "#4b5455",  # light on coat and folds
    "B": "#62443d",  # warm beard and shadow
    "R": "#aa6652",
    "P": "#e9a47e",
    "S": "#ffcea1",
    "C": "#d2d3bf",  # shadow of the band and shoelaces
    "W": "#fff5e8",  # creme Farol
}
COLORS = {key: ImageColor.getcolor(value, "RGBA") for key, value in PALETTE.items()}
WIDTH, HEIGHT = 52, 22


def stamp(canvas, x, y, rows, facing=1):
    for dy, row in enumerate(rows.strip().split()):
        for dx, color in enumerate(row):
            if color != ".":
                canvas.putpixel((x + dx * facing, y + dy), COLORS[color])


# The trunks, heads and feet retain the position during the gesture.
MAN = """
....BRRRB
...RSSSSPR
...PSSSSSP
..RPIIIIII
..RPIWIPCI
...BIBPSIB
....BIBBIB
..IDGBPPBI
..DGDIWCIIG
..DDGICWWDD
..GWWWCWWWC
..DCCCIWWCI
..DGDDIWCDI
..IDDDICCDI
...IIGIIIDI
...ICDI.IDI
...IDGI.DDI
...IGD..IDI
..IWCW..ICWI
..CWWI..CWWWI
"""
WOMAN = """
....IDDDI
...IDGGDDI
..IDGPDIDI
..IDPSPDDI
..IDBSSIBDI
..IDSSSPSDI
..IIBPSSBDI
...DDBPRDI
...DPSSPDI
...IDPSIGI
...IDDDGDI
....IDGDI
...IDGDDPI
...IGDDIPRI
..IDGDDISPDI
..IDDI..SPI
...IR...RPI
..ICWI..ICWI
..CWWI..CWWI
"""

# Each design of the sleeve includes shoulder, elbow, fist and hand.
# The shoulder is in (16, 8). Each position has its silhouette.
MAN_ARMS = {
    "baixo": (8, """
        .......I
        ......GD
        .....IGD
        .....IDD
        ....IGDI
        ....IDDI
        ....IICI
        .....RP
        .....PSB
        ......R
    """),
    "dobrado": (8, """
        .......D
        ......GD
        ..RS.IGD
        .PSSIIGD
        ..PCIDDI
        ...IGDI
        ....II
    """),
    "aberto": (4, """
        ..SP
        .SSP
        .RPS
        ..PCI
        ..IGDI.D
        ...DGDGD
        ....IDGD
        .....IDD
    """),
    "dentro": (3, """
        ....SP
        ...RSSP
        ....SSP
        ....RPI
        ....ICD
        ....IGDD
        ....IDGD
        .....IDD
        ......II
    """),
    "fora": (4, """
        .SP
        SSP
        RPS
        .PCI
        .IGDI..D
        ..DGDDGD
        ...IDGGD
        .....IDD
    """),
    "regresso": (8, """
        .......D
        ......GD
        .....IGD
        ..SP.IGD
        .RSPIDDI
        ..RCIGDI
        ...IDDI
        ....II
    """),
}

# Her shoulder is a pixel below.
WOMAN_ARMS = {
    "baixo": (9, """
        .......R
        ......PS
        ......SP
        .....RSP
        .....RSP
        .....RP
        .....PS
        .....PR
    """),
    "dobrado": (9, """
        .......P
        ......SS
        ..SP..SP
        .RSP.RSP
        ..PSSSPR
        ...RPPB
    """),
    "aberto": (5, """
        ..SP
        .SSP
        .RPS
        ..PSR
        ...SP..P
        ...RPPSS
        ....RPPR
    """),
    "dentro": (4, """
        ....SP
        ...RSSP
        ....SSP
        ....RSP
        ....RSP
        ....RS.P
        ....RPSS
        .....RPR
    """),
    "regresso": (9, """
        .......P
        ......SS
        ......SP
        .....RSP
        ...SPPSR
        ..RPSPR
        ...RR
    """),
}

PHASES = [
    ("baixo", "baixo"),
    ("dobrado", "baixo"),
    ("aberto", "dobrado"),
    ("dentro", "aberto"),
    ("fora", "dentro"),
    ("dentro", "aberto"),
    ("regresso", "dentro"),
    ("baixo", "regresso"),
]


def render(man_pose, woman_pose):
    frame = Image.new("RGBA", (WIDTH, HEIGHT))
    y, arm = MAN_ARMS[man_pose]
    stamp(frame, 9, y, arm)
    y, arm = WOMAN_ARMS[woman_pose]
    stamp(frame, 42, y, arm, facing=-1)
    stamp(frame, 14, 1, MAN)
    stamp(frame, 26, 2, WOMAN)
    # Her inner hand lands on his shoulder throughout the wave.
    stamp(frame, 24, 8, """
        RPSP
        .RRPSSP
        ....RRP
    """)
    return frame


if __name__ == "__main__":
    atlas = Image.new("RGBA", (WIDTH * len(PHASES), HEIGHT))
    for index, poses in enumerate(PHASES):
        atlas.paste(render(*poses), (index * WIDTH, 0))
    atlas.save(Path(__file__).with_name("casal-tv-atlas.png"))
