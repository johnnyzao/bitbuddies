"""Exports approved illustration of the empty BitBuddies office."""

import argparse
from pathlib import Path

from PIL import Image

ASSETS = Path(__file__).resolve().parent
SOURCE = ASSETS / "bitbuddies" / "empty-office.png"
PUBLIC = ASSETS.parent.parent / "bitbuddies-frontend" / "public" / "assets"
OUTPUT = PUBLIC / "illustrations" / "empty-office.png"
NATIVE_SIZE = (480, 270)
SCALE = 2


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--out", type=Path, default=OUTPUT, help="Destination PNG file")
    destination = parser.parse_args().out

    with Image.open(SOURCE) as image:
        if image.size != NATIVE_SIZE or image.mode != "RGBA" or image.getchannel("A").getextrema() != (255, 255):
            raise ValueError("The native illustration must be an opaque PNG RGBA of 480 × 270 px")
        rendered = image.resize((image.width * SCALE, image.height * SCALE), Image.Resampling.NEAREST)
        destination.parent.mkdir(parents=True, exist_ok=True)
        rendered.save(destination, optimize=True)


if __name__ == "__main__":
    main()
