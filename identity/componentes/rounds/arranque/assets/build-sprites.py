"""Export an anchored console gesture from the BitBuddies human gallery sprite."""
from pathlib import Path
from PIL import Image, ImageDraw

root = Path(__file__).parent
cast = Image.open(root / 'cast.png').convert('RGBA')
base = cast.crop((0, 3 * 34, 24, 4 * 34))
blink = cast.crop((24, 3 * 34, 48, 4 * 34))
sheet = Image.new('RGBA', (120, 34))
sheet.paste(base, (0, 0))
sheet.paste(blink, (24, 0))
for i, (elbow, wrist) in enumerate((((14, 21), (17, 21)), ((16, 20), (20, 19)), ((16, 19), (22, 18)))):
    frame = base.copy()
    d = ImageDraw.Draw(frame)
    shoulder = (11, 18)
    d.line([shoulder, elbow, wrist], fill='#202a32', width=4)
    d.line([shoulder, elbow], fill='#285768', width=2)
    d.line([(11, 17), (elbow[0] - 1, elbow[1] - 1)], fill='#4b8492')
    d.line([elbow, wrist], fill='#285768', width=2)
    x, y = wrist
    d.rectangle((x-1, y-1, x+1, y+1), fill='#202a32')
    d.point((x, y), fill='#e7aa7a')
    d.point((x+1, y), fill='#c78760')
    sheet.paste(frame, (24 * (i+2), 0))
sheet.save(root / 'console-gesture.png', optimize=True)
