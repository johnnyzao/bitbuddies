"""Join the website's Night Shift GIF to the author's Day Shift film."""

import argparse
from bisect import bisect_right
from io import BytesIO
from pathlib import Path
import shutil
import subprocess

from PIL import Image, ImageSequence


WIDTH, HEIGHT, FPS = 1280, 720, 60
INTRO_FRAMES = 72
SPARK_FRAME = 49
DISSOLVE_FRAME = 58
# Preserve the GIF's approach and spark, with a shorter idle hold after pressing play.
GIF_CUES = (0, 9, 22, 36, SPARK_FRAME, DISSOLVE_FRAME)
GIF = Path(__file__).resolve().parents[1] / 'website/assets/shots/turno-da-noite.gif'


def smooth(value):
    t = max(0, min(1, value))
    return t * t * (3 - 2 * t)


def frame_view(frame, push):
    # Match the site's centered 16:9 cover, then push toward the circuit board.
    w, h = frame.size
    crop_h = h / (1 + 0.43 * push)
    crop_w = crop_h * WIDTH / HEIGHT
    cx = w * (0.50 + 0.007 * push)
    cy = h * (0.50 + 0.058 * push)
    crop = tuple(round(n) for n in (cx - crop_w / 2, cy - crop_h / 2, cx + crop_w / 2, cy + crop_h / 2))
    return frame.crop(crop).resize((WIDTH, HEIGHT), Image.Resampling.NEAREST)


def ffmpeg_path(override):
    if path := override or shutil.which('ffmpeg'):
        return path
    from imageio_ffmpeg import get_ffmpeg_exe
    return get_ffmpeg_exe()


def render(source, dest, ffmpeg):
    with Image.open(GIF) as image:
        frames = [frame.convert('RGB') for frame in ImageSequence.Iterator(image)]
    scale = f'scale={WIDTH}:{HEIGHT}:flags=lanczos'
    extract = subprocess.check_output([
        ffmpeg, '-nostdin', '-loglevel', 'error', '-i', str(source), '-frames:v', '1',
        '-vf', scale, '-f', 'image2pipe', '-c:v', 'png', 'pipe:1',
    ])
    with Image.open(BytesIO(extract)) as first:
        film_start = first.convert('RGB')

    intro_ms = INTRO_FRAMES * 1000 // FPS
    filters = (
        '[0:v]scale=out_color_matrix=bt709,format=yuv420p,setsar=1[intro];'
        f'[1:v]{scale}:out_color_matrix=bt709,format=yuv420p,setsar=1,setpts=PTS-STARTPTS[film];'
        f'[intro][film]concat=n=2:v=1:a=0,settb=1/{FPS},setpts=N[picture];'
        f'[1:a]adelay={intro_ms}:all=1[sound]'
    )
    dest.mkdir(parents=True, exist_ok=True)
    command = [
        ffmpeg, '-loglevel', 'error', '-n', '-f', 'rawvideo', '-pixel_format', 'rgb24',
        '-video_size', f'{WIDTH}x{HEIGHT}', '-framerate', str(FPS), '-i', 'pipe:0',
        '-i', str(source), '-filter_complex', filters, '-map', '[picture]', '-map', '[sound]',
        '-map_metadata', '-1', '-r', str(FPS), '-fps_mode', 'cfr', '-c:v', 'libx264', '-preset', 'slow', '-crf', '21',
        '-maxrate', '2600k', '-bufsize', '5200k', '-g', '120', '-pix_fmt', 'yuv420p',
        '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709',
        '-c:a', 'aac', '-b:a', '128k', '-movflags', '+faststart', str(dest / 'turno-do-dia.mp4'),
    ]
    with subprocess.Popen(command, stdin=subprocess.PIPE) as encoder:
        for n in range(INTRO_FRAMES):
            push = smooth((n - SPARK_FRAME) / 17)
            frame = frame_view(frames[bisect_right(GIF_CUES, n) - 1], push)
            fade = smooth((n - DISSOLVE_FRAME) / (INTRO_FRAMES - 1 - DISSOLVE_FRAME))
            if fade:
                frame = Image.blend(frame, film_start, fade)
            encoder.stdin.write(frame.tobytes())
        encoder.stdin.close()
        if status := encoder.wait():
            raise subprocess.CalledProcessError(status, command)
    frame_view(frames[0], 0).save(dest / 'turno-do-dia.webp', lossless=True, method=6)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('presentation', type=Path, help='Original BitBuddies-Turno-do-Dia.mp4')
    parser.add_argument('destination', type=Path, help='Directory for the MP4 and WebP poster')
    parser.add_argument('--ffmpeg', help='Path to FFmpeg when not on PATH')
    args = parser.parse_args()
    render(args.presentation, args.destination, ffmpeg_path(args.ffmpeg))
