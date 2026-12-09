"""Slice character sprites by transparent gaps and register them centered on a shared ground line."""

from __future__ import annotations

import argparse
import json
from pathlib import Path

from PIL import Image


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


def find_non_empty_bands(has_pixels: list[bool]) -> list[tuple[int, int]]:
    bands: list[tuple[int, int]] = []
    in_band = False
    start = 0
    for idx, active in enumerate(has_pixels):
        if active and not in_band:
            in_band = True
            start = idx
        elif not active and in_band:
            in_band = False
            bands.append((start, idx))
    if in_band:
        bands.append((start, len(has_pixels)))
    return bands


def compute_horizontal_center(sprite: Image.Image, alpha_threshold: int) -> float:
    pixels = sprite.load()
    width, height = sprite.size
    legs_start_y = int(height * 0.65)
    leg_xs = [
        x
        for y in range(legs_start_y, height)
        for x in range(width)
        if pixels[x, y][3] > alpha_threshold
    ]
    if leg_xs:
        return (min(leg_xs) + max(leg_xs) + 1) / 2.0
    return width / 2.0


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--source", type=Path, required=True)
    parser.add_argument("--output-dir", type=Path, required=True)
    parser.add_argument("--name", required=True)
    parser.add_argument("--columns", type=int, default=8)
    parser.add_argument("--rows", type=int, required=True)
    parser.add_argument("--frame-width", type=int, default=36)
    parser.add_argument("--frame-height", type=int, default=72)
    parser.add_argument("--ground-y", type=int, default=70)
    parser.add_argument("--alpha-threshold", type=int, default=10)
    parser.add_argument("--row-labels", nargs="+", required=True)
    args = parser.parse_args()

    source_path = args.source.resolve()
    output_dir = args.output_dir.resolve()
    source = Image.open(source_path).convert("RGBA")
    pixels = source.load()

    if args.columns != len(DIRECTIONS) or len(args.row_labels) != args.rows:
        raise ValueError("Provide one row label per row and exactly eight direction columns.")

    row_has = [any(pixels[x, y][3] > args.alpha_threshold for x in range(source.width)) for y in range(source.height)]
    row_bands = find_non_empty_bands(row_has)
    if len(row_bands) != args.rows:
        raise ValueError(f"Expected {args.rows} sprite rows in {source_path.name}, found {len(row_bands)}: {row_bands}")

    expected_width = args.columns * args.frame_width
    expected_height = args.rows * args.frame_height
    anchor_x = args.frame_width / 2.0

    output_dir.mkdir(parents=True, exist_ok=True)
    frames_dir = output_dir / "frames" / args.name
    frames_dir.mkdir(parents=True, exist_ok=True)
    sheet = Image.new("RGBA", (expected_width, expected_height), (0, 0, 0, 0))
    frame_metadata: list[dict[str, object]] = []
    portrait_saved = False

    for row, (ry0, ry1) in enumerate(row_bands):
        col_has = [any(pixels[x, y][3] > args.alpha_threshold for y in range(ry0, ry1)) for x in range(source.width)]
        col_bands = find_non_empty_bands(col_has)
        if len(col_bands) != args.columns:
            raise ValueError(
                f"Expected {args.columns} sprites in row {row} of {source_path.name}, found {len(col_bands)}: {col_bands}"
            )

        row_dir = frames_dir / args.row_labels[row]
        row_dir.mkdir(parents=True, exist_ok=True)

        for column, direction in enumerate(DIRECTIONS):
            cx0, cx1 = col_bands[column]
            band_crop = source.crop((cx0, ry0, cx1, ry1))
            alpha_mask = band_crop.getchannel("A").point(lambda a: 255 if a > args.alpha_threshold else 0)
            local_bbox = alpha_mask.getbbox()
            if local_bbox is None:
                raise ValueError(f"Empty frame in row {row}, direction {direction}.")

            sprite = band_crop.crop(local_bbox)
            sw, sh = sprite.size
            if sw > args.frame_width or sh > args.ground_y:
                raise ValueError(
                    f"Sprite {sw}x{sh} at row {row} {direction} exceeds {args.frame_width}x{args.ground_y}."
                )

            body_center_x = compute_horizontal_center(sprite, args.alpha_threshold)
            dx = round(anchor_x - body_center_x)
            dx = max(0, min(args.frame_width - sw, dx))
            dy = args.ground_y - sh

            frame = Image.new("RGBA", (args.frame_width, args.frame_height), (0, 0, 0, 0))
            frame.alpha_composite(sprite, (dx, dy))

            frame.save(row_dir / f"{direction}.png", optimize=True)
            sheet.alpha_composite(frame, (column * args.frame_width, row * args.frame_height))

            if not portrait_saved and row == 0 and column == 0:
                sprite.save(output_dir / f"{args.name}-portrait.png", optimize=True)
                portrait_saved = True

            source_crop = [
                cx0 + local_bbox[0],
                ry0 + local_bbox[1],
                cx0 + local_bbox[2],
                ry0 + local_bbox[3],
            ]
            frame_metadata.append({
                "row": row,
                "rowLabel": args.row_labels[row],
                "column": column,
                "direction": direction,
                "sourceCrop": source_crop,
                "visibleBounds": [dx, dy, dx + sw, dy + sh],
            })

    sheet_path = output_dir / f"{args.name}.png"
    sheet.save(sheet_path, optimize=True)
    manifest = {
        "schema": "blackclover.native-pixel-crops.v2",
        "source": source_path.as_posix(),
        "sourceSize": list(source.size),
        "sheet": sheet_path.name,
        "sheetSize": [expected_width, expected_height],
        "frameSize": [args.frame_width, args.frame_height],
        "groundLine": args.ground_y,
        "grid": {"columns": args.columns, "rows": args.rows},
        "directions": list(DIRECTIONS),
        "rowLabels": args.row_labels,
        "artChanges": "none; extracted by sprite bounds and centered on shared ground anchor",
        "frames": frame_metadata,
    }
    (output_dir / f"{args.name}.json").write_text(
        json.dumps(manifest, ensure_ascii=False, indent=2) + "\n",
        encoding="utf-8",
    )
    print(f"Cut & centered {len(frame_metadata)} frames: {sheet_path} ({expected_width}x{expected_height})")


if __name__ == "__main__":
    main()
