"""Key supplied punch GIFs and assemble a direction-by-frame Phaser sheet."""

from __future__ import annotations

import argparse
import json
from pathlib import Path

from PIL import Image, ImageSequence


DIRECTIONS = (
    "south",
    "south-west",
    "west",
    "north-west",
    "north",
    "north-east",
    "east",
    "south-east",
)
SUPPLIED = ("south", "south-west", "west", "north", "east", "south-east")
FRAME_SIZE = 100
FRAME_COUNT = 8
KEY_GREEN = (0, 255, 0)


def is_green_screen(pixel: tuple[int, int, int, int]) -> bool:
    red, green, blue, alpha = pixel
    return alpha > 0 and green >= 145 and green - red >= 65 and green - blue >= 60


def key_green(frame: Image.Image) -> Image.Image:
    pixels = frame.convert("RGBA")
    data = pixels.load()
    for y in range(pixels.height):
        for x in range(pixels.width):
            if is_green_screen(data[x, y]):
                data[x, y] = (0, 0, 0, 0)
    return pixels


def read_gif(path: Path) -> list[Image.Image]:
    gif = Image.open(path)
    if gif.size != (FRAME_SIZE, FRAME_SIZE):
        raise ValueError(f"{path.name}: expected 100x100, got {gif.width}x{gif.height}.")
    frames = [key_green(frame.copy()) for frame in ImageSequence.Iterator(gif)]
    if len(frames) != FRAME_COUNT:
        raise ValueError(f"{path.name}: expected 8 frames, got {len(frames)}.")
    if any(frame.getchannel("A").getbbox() is None for frame in frames):
        raise ValueError(f"{path.name}: empty frame after green-screen keying.")
    return frames


def read_generated_frames(directory: Path) -> list[Image.Image] | None:
    paths = [directory / f"frame_{index:02d}.png" for index in range(FRAME_COUNT)]
    if not all(path.is_file() for path in paths):
        return None
    frames: list[Image.Image] = []
    for path in paths:
        frame = Image.open(path).convert("RGBA")
        if frame.size != (FRAME_SIZE, FRAME_SIZE):
            raise ValueError(f"{path}: expected PixelForge frame canvas 100x100, got {frame.size}.")
        if frame.getchannel("A").getbbox() is None:
            raise ValueError(f"{path}: generated animation frame is empty.")
        frames.append(frame)
    return frames


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--source-dir", type=Path, default=Path("public/assets/combat/punch/source"))
    parser.add_argument("--output-dir", type=Path, default=Path("public/assets/combat/punch"))
    parser.add_argument("--generated-dir", type=Path, default=Path("public/assets/combat/punch/generated"))
    args = parser.parse_args()

    source_dir = args.source_dir.resolve()
    output_dir = args.output_dir.resolve()
    generated_dir = args.generated_dir.resolve()
    frames: dict[str, list[Image.Image]] = {}
    sources: dict[str, str] = {}

    for direction in SUPPLIED:
        frames[direction] = read_gif(source_dir / f"Idle_v3_punch_{direction}.gif")
        sources[direction] = f"supplied-gif:Idle_v3_punch_{direction}.gif"

    missing: list[str] = []
    for direction in ("north-west", "north-east"):
        generated = read_generated_frames(generated_dir / direction)
        if generated is None:
            frames[direction] = [frame.copy() for frame in frames["north"]]
            sources[direction] = "temporary-fallback:north"
            missing.append(direction)
        else:
            frames[direction] = generated
            sources[direction] = f"pixelforge-frames:{direction}"

    atlas = Image.new("RGBA", (FRAME_SIZE * FRAME_COUNT, FRAME_SIZE * len(DIRECTIONS)), (0, 0, 0, 0))
    for row, direction in enumerate(DIRECTIONS):
        for column, frame in enumerate(frames[direction]):
            atlas.alpha_composite(frame, (column * FRAME_SIZE, row * FRAME_SIZE))

    output_dir.mkdir(parents=True, exist_ok=True)
    atlas_path = output_dir / "punch-directions.png"
    atlas.save(atlas_path, optimize=True)
    manifest = {
        "schema": "blackclover.punch-animation.v1",
        "atlas": atlas_path.name,
        "frameSize": [FRAME_SIZE, FRAME_SIZE],
        "frameCount": FRAME_COUNT,
        "directionOrder": list(DIRECTIONS),
        "groundAnchor": {"x": FRAME_SIZE / 2, "y": 85},
        "sourceDurationMs": 200,
        "gameFrameRate": 12,
        "sources": sources,
        "missingGeneratedDirections": missing,
        "key": {"color": "#00ff00", "method": "pixel color key", "resampler": "none"},
    }
    (output_dir / "punch-directions.json").write_text(
        json.dumps(manifest, ensure_ascii=False, indent=2) + "\n",
        encoding="utf-8",
    )
    summary = f"Assembled {len(DIRECTIONS) * FRAME_COUNT} punch frames into {atlas_path}."
    if missing:
        summary += f" Missing PixelForge directions using temporary north pose: {', '.join(missing)}."
    print(summary)


if __name__ == "__main__":
    main()
