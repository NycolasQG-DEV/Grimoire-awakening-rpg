"""Register directional character frames to one shared center and ground line.

The tool preserves each source pixel. It translates frames inside their fixed
canvas and never resizes, filters, recolors, or redraws the artwork.
"""

from __future__ import annotations

import argparse
import json
from pathlib import Path
from statistics import median

from PIL import Image


DIRECTION_ORDER = [
    "south",
    "south-west",
    "west",
    "north-west",
    "north",
    "north-east",
    "east",
    "south-east",
]


def alpha_bounds(frame: Image.Image, threshold: int) -> tuple[int, int, int, int] | None:
    alpha = frame.getchannel("A")
    mask = alpha.point(lambda value: 255 if value >= threshold else 0)
    return mask.getbbox()


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--input", type=Path, required=True)
    parser.add_argument("--output", type=Path, required=True)
    parser.add_argument("--frame-size", type=int, default=96)
    parser.add_argument("--columns", type=int, default=8)
    parser.add_argument("--rows", type=int, required=True)
    parser.add_argument("--anchor-x", type=float, default=48)
    parser.add_argument("--ground-y", type=int, default=86)
    parser.add_argument("--alpha-threshold", type=int, default=16)
    args = parser.parse_args()

    source_path = args.input.resolve()
    output_path = args.output.resolve()
    sheet = Image.open(source_path).convert("RGBA")
    expected_size = (args.columns * args.frame_size, args.rows * args.frame_size)
    if sheet.size != expected_size:
        raise ValueError(f"Expected {expected_size[0]}x{expected_size[1]} sheet, got {sheet.width}x{sheet.height}")
    if len(DIRECTION_ORDER) != args.columns:
        raise ValueError("Direction order must match the number of columns.")
    if not 0 <= args.ground_y < args.frame_size or not 0 <= args.anchor_x < args.frame_size:
        raise ValueError("Ground anchor and horizontal anchor must stay inside the frame.")

    output = Image.new("RGBA", sheet.size, (0, 0, 0, 0))
    frames: list[dict[str, object]] = []
    for row in range(args.rows):
        for column, direction in enumerate(DIRECTION_ORDER):
            left = column * args.frame_size
            top = row * args.frame_size
            frame = sheet.crop((left, top, left + args.frame_size, top + args.frame_size))
            bounds = alpha_bounds(frame, args.alpha_threshold)
            if bounds is None:
                raise ValueError(f"Empty frame at row {row}, direction {direction}.")

            x0, y0, x1, y1 = bounds
            dx = round(args.anchor_x - ((x0 + x1) / 2))
            dy = args.ground_y - y1
            placed_bounds = (x0 + dx, y0 + dy, x1 + dx, y1 + dy)
            if placed_bounds[0] < 0 or placed_bounds[1] < 0 or placed_bounds[2] > args.frame_size or placed_bounds[3] > args.frame_size:
                raise ValueError(f"Frame would be clipped at row {row}, direction {direction}: {placed_bounds}.")

            output.alpha_composite(frame, (left + dx, top + dy))
            frames.append({
                "row": row,
                "direction": direction,
                "sourceBounds": list(bounds),
                "translation": {"x": dx, "y": dy},
                "registeredBounds": list(placed_bounds),
                "visibleHeight": y1 - y0,
            })

    output_path.parent.mkdir(parents=True, exist_ok=True)
    output.save(output_path, optimize=True)
    visible_heights = [int(frame["visibleHeight"]) for frame in frames]
    report = {
        "schema": "blackclover.registered-character-sheet.v1",
        "source": source_path.as_posix(),
        "output": output_path.as_posix(),
        "frameSize": args.frame_size,
        "columns": args.columns,
        "rows": args.rows,
        "directionOrder": DIRECTION_ORDER,
        "registration": {
            "alphaThreshold": args.alpha_threshold,
            "horizontalCenter": args.anchor_x,
            "groundLine": args.ground_y,
            "resampling": "none",
            "pixelTreatment": "translated unchanged",
        },
        "visibleHeightRange": [min(visible_heights), max(visible_heights)],
        "visibleHeightMedian": median(visible_heights),
        "frames": frames,
    }
    output_path.with_suffix(".json").write_text(
        json.dumps(report, ensure_ascii=False, indent=2) + "\n",
        encoding="utf-8",
    )
    print(f"Registered {len(frames)} frames: {output_path} (center x={args.anchor_x:g}, ground y={args.ground_y})")


if __name__ == "__main__":
    main()
