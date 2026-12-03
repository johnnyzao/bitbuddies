"""Generate 16-phase sheets using the rims of BitBuddies RGBA profiles."""

from math import cos, sin, tau
from pathlib import Path

from PIL import Image, ImageChops

ASSETS = Path(__file__).resolve().parent
WIDTH, HEIGHT = 58, 24
PHASES = 16
AXLE_Y = 16
FLEET = (
    ("citroen-saxo-1998", (14, 43)),
    ("peugeot-206-gti", (14, 43)),
    ("toyota-supra-mk4", (12, 44)),
    ("ferrari-laferrari-perfil", (12, 44)),
    ("porsche-911-gt3-rs-perfil", (13, 44)),
    ("lamborghini-aventador-svj-perfil", (12, 44)),
)
# Rotation circumscribed to the rim. Tire, cube and shadow are anchored.
RIM = tuple(
    (x, y)
    for y in range(-2, 3)
    for x in range(-2, 3)
    if abs(x) + abs(y) < 4 and (x, y) != (0, 0)
)


def write_frames(name, axles):
    original = Image.open(ASSETS / f"{name}.png").convert("RGBA")
    assert original.size == (WIDTH, HEIGHT), name
    atlas = Image.new("RGBA", (WIDTH * PHASES, HEIGHT))
    atlas.paste(original, (0, 0))
    allowed = {(axle_x + x, AXLE_Y + y) for axle_x in axles for x, y in RIM}

    for axle_x in axles:
        assert original.getpixel((axle_x, 20))[3] == 255, (name, axle_x)
        assert all(original.getpixel((axle_x + x, AXLE_Y + y))[3] == 255 for x, y in RIM), name
        assert original.getpixel((axle_x, AXLE_Y)) != original.getpixel((axle_x, AXLE_Y + 4)), name

    for phase in range(1, PHASES):
        theta = tau * phase / PHASES
        frame = original.copy()
        for x, y in RIM:
            u, v = cos(theta) * x + sin(theta) * y, -sin(theta) * x + cos(theta) * y
            sx, sy = min(RIM, key=lambda offset: (offset[0] - u)**2 + (offset[1] - v)**2)
            for axle_x in axles:
                frame.putpixel((axle_x + x, AXLE_Y + y), original.getpixel((axle_x + sx, AXLE_Y + sy)))

        for x in range(WIDTH):
            for y in range(HEIGHT):
                old, new = original.getpixel((x, y)), frame.getpixel((x, y))
                assert old[3] == new[3] and ((x, y) in allowed or old == new), (name, phase, x, y)
        atlas.paste(frame, (phase * WIDTH, 0))

    frames = [atlas.crop((i * WIDTH, 0, (i + 1) * WIDTH, HEIGHT)) for i in range(PHASES)]
    assert ImageChops.difference(original, frames[0]).getbbox(alpha_only=False) is None, name
    for axle_x in axles:
        rims = [f.crop((axle_x - 2, 14, axle_x + 3, 19)).tobytes() for f in frames]
        assert len(set(rims)) >= 4, name

    atlas.save(ASSETS / f"{name}-rodas.png", optimize=True)


def main():
    for name, axles in FLEET:
        write_frames(name, axles)
        print(f"{name}: {PHASES} phases, two rims, silhouette and rest verified.")



if __name__ == "__main__":
    main()
