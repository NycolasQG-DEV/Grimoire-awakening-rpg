"""Derive 8-way pixel relief sprites from the scenery already in the project.

The source image remains the front artwork. Each opaque pixel gains a shallow
depth layer, then the image is projected at eight yaw angles. Tree tops also
get four one-pixel wind poses. No replacement art or external sprite sheets.
"""

from __future__ import annotations

import json
import math
from pathlib import Path

from PIL import Image


ROOT = Path(__file__).resolve().parents[1]
PUBLIC = ROOT / "public"
OUTPUT_DIR = PUBLIC / "assets/generated/directional-props"
DIRECTION_COUNT = 8
DIRECTIONS = (
    "north",
    "north-east",
    "east",
    "south-east",
    "south",
    "south-west",
    "west",
    "north-west",
)
TREE_SWAY_OFFSETS = (0, 2, 0, -2)

# Every entry names a sprite already used by the game's terrain. Colour
# variants stay separate assets so biomes keep their original palettes.
ASSETS = {
    "tree-green": ("assets/generated/trees/tree-green.png", "tree"),
    "tree-yellow": ("assets/generated/trees/tree-yellow.png", "tree"),
    "tree-orange": ("assets/generated/trees/tree-orange.png", "tree"),
    "tree-dark": ("assets/props/tree_dark.png", "tree"),
    "tree-pine": ("assets/generated/trees/tree-pine.png", "tree"),
    "tree-frost-pine": ("assets/generated/trees/tree-frost-pine.png", "tree"),
    "tree-brown-pine": ("assets/generated/trees/tree-brown-pine.png", "tree"),
    "tree-red-pine": ("assets/generated/trees/tree-red-pine.png", "tree"),
    "tree-dry": ("assets/generated/trees/tree-dry.png", "tree"),
    "tree-sapling": ("assets/generated/trees/tree-sapling.png", "tree"),
    "bush": ("assets/props/bush.png", "prop"),
    "bush-dry": ("assets/props/vegetation2.png", "prop"),
    "rock": ("assets/props/rock.png", "prop"),
    "rock-gray": ("assets/props/rock_gray.png", "prop"),
    "rock-small": ("assets/props/rock_small.png", "prop"),
}


def sway_offset(y: int, height: int, amount: int) -> int:
    pivot = round(height * 0.58)
    if amount == 0 or y >= pivot:
        return 0
    return round(amount * (pivot - y) / max(1, pivot))


def render_view(source: Image.Image, angle: float, depth_ratio: float, sway: int) -> Image.Image:
    width, height = source.size
    pixels = source.load()
    row_depths: list[int] = []
    for y in range(height):
        occupied = [x for x in range(width) if pixels[x, y][3] > 0]
        row_width = occupied[-1] - occupied[0] + 1 if occupied else 0
        row_depths.append(max(1, round(row_width * depth_ratio)))
    max_depth = max(row_depths, default=1)
    sway_padding = max(abs(value) for value in TREE_SWAY_OFFSETS)
    projected_width = math.ceil(math.hypot(width - 1 + sway_padding * 2, max_depth)) + 4
    center_x = (projected_width - 1) // 2
    source_center_x = (width - 1) // 2
    output = Image.new("RGBA", (projected_width, height), (0, 0, 0, 0))
    result = output.load()
    z_buffer = [[math.inf] * projected_width for _ in range(height)]
    cos_a = math.cos(angle)
    sin_a = math.sin(angle)

    for y in range(height):
        row_sway = sway_offset(y, height, sway)
        row_depth = row_depths[y]
        depth_center = row_depth // 2
        occupied = [x for x in range(width) if pixels[x, y][3] > 0]
        if not occupied:
            continue

        if abs(cos_a) < 0.15:
            left_x, right_x = occupied[0], occupied[-1]
            for z in range(row_depth + 1):
                fraction = z / max(1, row_depth)
                if sin_a < 0:
                    fraction = 1 - fraction
                source_x = round(left_x + (right_x - left_x) * fraction)
                red, green, blue, alpha = pixels[source_x, y]
                if alpha == 0:
                    continue
                projected_x = center_x + round((z - depth_center) * sin_a)
                if 0 <= projected_x < projected_width:
                    result[projected_x, y] = (
                        round(red * 0.94),
                        round(green * 0.94),
                        round(blue * 0.94),
                        alpha,
                    )
            continue

        for x in range(width):
            red, green, blue, alpha = pixels[x, y]
            if alpha == 0:
                continue

            source_x = x + row_sway
            centered_x = source_x - source_center_x
            for z in range(row_depth + 1):
                centered_z = z - depth_center
                projected_x = round(center_x + centered_x * cos_a + centered_z * sin_a)
                if projected_x < 0 or projected_x >= projected_width:
                    continue
                camera_depth = -centered_x * sin_a + centered_z * cos_a
                if camera_depth >= z_buffer[y][projected_x]:
                    continue

                # Original face keeps its exact palette. Extruded side pixels
                # darken slightly to reveal depth without repainting the art.
                side = z not in (0, row_depth)
                shade = 0.9 if side else 1.0
                result[projected_x, y] = (
                    round(red * shade),
                    round(green * shade),
                    round(blue * shade),
                    alpha,
                )
                z_buffer[y][projected_x] = camera_depth

    return output


def build_asset(key: str, source_ref: str, category: str) -> dict[str, object]:
    source_path = PUBLIC / source_ref
    if not source_path.is_file():
        raise FileNotFoundError(f"Missing in-project sprite for {key}: {source_path}")

    original = Image.open(source_path).convert("RGBA")
    width, height = original.size
    depth_ratio = 0.24 if category == "tree" else 0.4
    motions = TREE_SWAY_OFFSETS if category == "tree" else (0,)
    directions_atlas: list[Image.Image] = []

    for direction_index in range(DIRECTION_COUNT):
        angle = direction_index * math.tau / DIRECTION_COUNT
        for sway in motions:
            directions_atlas.append(render_view(original, angle, depth_ratio, sway))

    frame_width = max(frame.width for frame in directions_atlas)
    frame_height = max(frame.height for frame in directions_atlas)
    stride = len(motions)
    atlas = Image.new("RGBA", (frame_width * stride, frame_height * DIRECTION_COUNT), (0, 0, 0, 0))
    for direction_index in range(DIRECTION_COUNT):
        for motion_index in range(stride):
            frame = directions_atlas[direction_index * stride + motion_index]
            left = (frame_width - frame.width) // 2
            top = frame_height - frame.height
            atlas.alpha_composite(frame, (motion_index * frame_width + left, direction_index * frame_height + top))

    OUTPUT_DIR.mkdir(parents=True, exist_ok=True)
    reference_dir = OUTPUT_DIR / "references"
    reference_dir.mkdir(parents=True, exist_ok=True)
    atlas_path = OUTPUT_DIR / f"{key}.png"
    reference_path = reference_dir / f"{key}.png"
    atlas.save(atlas_path, optimize=True)
    original.save(reference_path, optimize=True)

    return {
        "file": atlas_path.relative_to(PUBLIC).as_posix(),
        "reference": reference_path.relative_to(PUBLIC).as_posix(),
        "source": source_ref,
        "frameWidth": frame_width,
        "frameHeight": frame_height,
        "frameCount": DIRECTION_COUNT * stride,
        "directionCount": DIRECTION_COUNT,
        "framesPerDirection": stride,
        "originX": 0.5,
        "originY": 1.0,
        "directions": list(DIRECTIONS),
        "animated": stride > 1,
        "artSource": "existing-derived",
        "derivation": "pixel-stack-8way" if category == "tree" else "sprite-depth-8way",
    }


def main() -> None:
    manifest = {
        "format": "blackclover.directional-props.v3",
        "directionCount": DIRECTION_COUNT,
        "directions": list(DIRECTIONS),
        "assets": {},
    }
    for key, (source_ref, category) in ASSETS.items():
        manifest["assets"][key] = build_asset(key, source_ref, category)

    (OUTPUT_DIR / "manifest.json").write_text(
        json.dumps(manifest, ensure_ascii=False, indent=2) + "\n",
        encoding="utf-8",
    )
    print(f"Built {len(ASSETS)} 8-way derived sprites from existing game art.")


if __name__ == "__main__":
    main()
