"""Remove only disconnected sheet-edge spill from PixelForge sprite cells.

All source pixels stay untouched except detached components farther than the
attachment radius from each actor's main silhouette. Nearby details remain.
"""

from __future__ import annotations

import argparse
import json
from collections import deque
from pathlib import Path

from PIL import Image


def components(image: Image.Image, threshold: int) -> list[list[tuple[int, int]]]:
    width, height = image.size
    pixels = image.load()
    visited: set[tuple[int, int]] = set()
    result: list[list[tuple[int, int]]] = []

    for y in range(height):
        for x in range(width):
            if (x, y) in visited or pixels[x, y][3] < threshold:
                continue
            queue = deque([(x, y)])
            visited.add((x, y))
            group: list[tuple[int, int]] = []
            while queue:
                current_x, current_y = queue.popleft()
                group.append((current_x, current_y))
                for next_y in range(max(0, current_y - 1), min(height, current_y + 2)):
                    for next_x in range(max(0, current_x - 1), min(width, current_x + 2)):
                        point = (next_x, next_y)
                        if point in visited or pixels[next_x, next_y][3] < threshold:
                            continue
                        visited.add(point)
                        queue.append(point)
            result.append(group)
    return result


def frame_report(frame: Image.Image, attachment_gap: int, threshold: int) -> tuple[Image.Image, dict[str, object]]:
    groups = components(frame, threshold)
    if len(groups) < 2:
        return frame, {"components": len(groups), "removedPixels": 0, "removedBounds": []}

    core = max(groups, key=len)
    nearby: set[tuple[int, int]] = set()
    for x, y in core:
        for dy in range(-attachment_gap, attachment_gap + 1):
            for dx in range(-attachment_gap, attachment_gap + 1):
                nearby.add((x + dx, y + dy))

    result = frame.copy()
    pixels = result.load()
    removed_bounds: list[list[int]] = []
    removed_count = 0
    for group in groups:
        if group is core or any(point in nearby for point in group):
            continue
        xs = [point[0] for point in group]
        ys = [point[1] for point in group]
        removed_bounds.append([min(xs), min(ys), max(xs) + 1, max(ys) + 1])
        for x, y in group:
            pixels[x, y] = (0, 0, 0, 0)
        removed_count += len(group)

    return result, {
        "components": len(groups),
        "removedPixels": removed_count,
        "removedBounds": removed_bounds,
    }


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--input", type=Path, required=True)
    parser.add_argument("--output-dir", type=Path, required=True)
    parser.add_argument("--prefix", required=True)
    parser.add_argument("--frame-size", type=int, default=96)
    parser.add_argument("--columns", type=int, default=8)
    parser.add_argument("--rows", type=int, required=True)
    parser.add_argument("--attachment-gap", type=int, default=4)
    parser.add_argument("--alpha-threshold", type=int, default=16)
    args = parser.parse_args()

    source = Image.open(args.input).convert("RGBA")
    expected = (args.columns * args.frame_size, args.rows * args.frame_size)
    if source.size != expected:
        raise ValueError(f"Expected a {expected[0]}x{expected[1]} PixelForge sheet, got {source.size}")

    args.output_dir.mkdir(parents=True, exist_ok=True)
    sheet = Image.new("RGBA", source.size, (0, 0, 0, 0))
    reports = []
    for row in range(args.rows):
        for column in range(args.columns):
            frame = source.crop((
                column * args.frame_size,
                row * args.frame_size,
                (column + 1) * args.frame_size,
                (row + 1) * args.frame_size,
            ))
            clean, report = frame_report(frame, args.attachment_gap, args.alpha_threshold)
            index = row * args.columns + column
            clean.save(args.output_dir / f"{args.prefix}-{index + 1}.png", optimize=True)
            sheet.alpha_composite(clean, (column * args.frame_size, row * args.frame_size))
            reports.append({"frame": index + 1, "row": row, "column": column, **report})

    sheet.save(args.output_dir / "sheet-transparent.png", optimize=True)
    (args.output_dir / "spill-clean.json").write_text(
        json.dumps({
            "schema": "blackclover.pixel-art-spill-clean.v1",
            "input": args.input.as_posix(),
            "frameSize": args.frame_size,
            "attachmentGap": args.attachment_gap,
            "alphaThreshold": args.alpha_threshold,
            "frames": reports,
        }, ensure_ascii=False, indent=2) + "\n",
        encoding="utf-8",
    )
    print(f"Cleaned detached spill on {len(reports)} frames; kept nearby sprite details.")


if __name__ == "__main__":
    main()
