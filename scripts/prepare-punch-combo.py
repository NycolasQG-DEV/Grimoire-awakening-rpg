"""Key and pack the supplied 16-frame, eight-direction punch combo GIFs."""

from __future__ import annotations

import json
from collections import deque
from pathlib import Path

from PIL import Image, ImageSequence


SOURCE_DIRECTIONS = (
    "north-west",
    "south",
    "south-east",
    "south-west",
    "west",
    "east",
    "north",
    "north-east",
)
DIRECTION_ORDER = (
    "south",
    "south-west",
    "west",
    "north-west",
    "north",
    "north-east",
    "east",
    "south-east",
)
FRAME_WIDTH = 100
FRAME_HEIGHT = 100
FRAME_COUNT = 16
PLAYER_FRAME_WIDTH = 36
PLAYER_FRAME_HEIGHT = 72
PLAYER_GROUND_Y = 70
ATTACK_GROUND_Y = 85
ATTACK_TO_PLAYER_Y_OFFSET = ATTACK_GROUND_Y - PLAYER_GROUND_Y
MOTION_BLEND_OVERLAP_PIXELS = 2
ATTACK_WAIST_HEM_OFFSET = 7
WAIST_SEAM_MAX_EARLY_SHIFT = 3
DIRECTION_WAIST_REFERENCE_ROWS = {
    "south": 59,
    "south-west": 60,
    "west": 59,
    "north-west": 58,
    "north": 60,
    "north-east": 57,
    "east": 61,
    "south-east": 58,
}
PLAYER_LOWER_START_Y_BY_DIRECTION = {
    direction: max(
        0,
        reference_y
        + ATTACK_WAIST_HEM_OFFSET
        - ATTACK_TO_PLAYER_Y_OFFSET
        - WAIST_SEAM_MAX_EARLY_SHIFT
        - MOTION_BLEND_OVERLAP_PIXELS,
    )
    for direction, reference_y in DIRECTION_WAIST_REFERENCE_ROWS.items()
}
PLAYER_LOWER_WAIST_CLEANUP_END_Y = 52
PLAYER_LOWER_CORE_X_MIN = 10
PLAYER_LOWER_CORE_X_MAX = 26
PLAYER_LOWER_MIN_LEG_BOTTOM_Y = 60
MOTION_TORSO_CENTER_X = FRAME_WIDTH // 2
MOTION_TORSO_X_MIN = 42
MOTION_TORSO_X_MAX = 58
MOTION_TORSO_ROWS_ABOVE_WAIST = 18
MOTION_TORSO_ROWS_BEFORE_BELT = 3
MOTION_TORSO_MAX_X_SHIFT = 4
MOTION_BLEND_MAX_PHASE_X_SHIFT = 2


def is_skin_tone(pixel: tuple[int, int, int, int]) -> bool:
    red, green, blue, alpha = pixel
    return bool(
        alpha
        and red >= 180
        and green >= 115
        and blue >= 75
        and red - green >= 18
        and green - blue >= 8
    )


def skin_and_outline_mask(frame: Image.Image, start_y: int, end_y: int) -> list[list[bool]]:
    """Find exposed hands plus one-pixel outline, without resampling source art."""
    rgba = frame.convert("RGBA")
    mask = [[False for _ in range(rgba.width)] for _ in range(rgba.height)]
    for y in range(max(0, start_y), min(rgba.height, end_y)):
        for x in range(rgba.width):
            if not is_skin_tone(rgba.getpixel((x, y))):
                continue
            for offset_y in (-1, 0, 1):
                for offset_x in (-1, 0, 1):
                    mask_y = y + offset_y
                    mask_x = x + offset_x
                    if 0 <= mask_y < rgba.height and 0 <= mask_x < rgba.width:
                        mask[mask_y][mask_x] = True
    return mask


def nearby_garment_pixel(
    frame: Image.Image,
    x: int,
    y: int,
    max_radius: int = 5,
) -> tuple[int, int, int, int] | None:
    """Find an untouched clothing pixel to replace a hand pixel over the waist."""
    pixels = frame.load()
    for radius in range(1, max_radius + 1):
        candidates: list[tuple[int, int, int, tuple[int, int, int, int]]] = []
        for offset_y in range(-radius, radius + 1):
            for offset_x in range(-radius, radius + 1):
                distance = abs(offset_x) + abs(offset_y)
                if distance != radius:
                    continue
                sample_x = x + offset_x
                sample_y = y + offset_y
                if not 0 <= sample_x < frame.width or not 0 <= sample_y < frame.height:
                    continue
                pixel = pixels[sample_x, sample_y]
                if pixel[3] and not is_skin_tone(pixel):
                    # Prefer the same row, then the nearest and upper cloth edge.
                    candidates.append((abs(offset_y), distance, sample_x, pixel))
        if candidates:
            candidates.sort(key=lambda item: (item[0], item[1], abs(item[2] - x)))
            return candidates[0][3]
    return None


def is_waist_brown(pixel: tuple[int, int, int, int]) -> bool:
    red, green, blue, alpha = pixel
    return bool(
        alpha
        and 35 <= red <= 145
        and red - green >= 8
        and green > blue + 2
        and green <= 110
    )


def median(values: list[int]) -> int:
    ordered = sorted(values)
    return ordered[len(ordered) // 2]


def find_waist_seam(frame: Image.Image, direction: str) -> list[int]:
    """Follow the waistband, with bounded per-frame movement and a smoothed pixel contour."""
    rgba = frame.convert("RGBA")
    pixels = rgba.load()
    reference_y = DIRECTION_WAIST_REFERENCE_ROWS[direction]
    row_scores = {
        y: sum(is_waist_brown(pixels[x, y]) for x in range(42, 59))
        for y in range(max(0, reference_y - 3), min(FRAME_HEIGHT, reference_y + 5))
    }
    best_score = max(row_scores.values(), default=0)
    best_y = min(
        (y for y, score in row_scores.items() if score == best_score),
        key=lambda y: (abs(y - reference_y), y),
        default=reference_y,
    )
    if best_score < 3:
        best_y = reference_y
    belt_center_y = min(reference_y + 2, max(reference_y - 2, best_y))
    default_seam_y = belt_center_y + ATTACK_WAIST_HEM_OFFSET

    profile = [default_seam_y] * FRAME_WIDTH
    for x in range(36, 65):
        belt_rows = [
            y
            for y in range(max(0, belt_center_y - 2), min(FRAME_HEIGHT, belt_center_y + 6))
            if is_waist_brown(pixels[x, y])
        ]
        if belt_rows:
            profile[x] = min(default_seam_y + 1, max(default_seam_y - 1, max(belt_rows) + 1))

    smoothed = [
        median(profile[max(0, x - 2):min(FRAME_WIDTH, x + 3)])
        for x in range(FRAME_WIDTH)
    ]
    for x in range(1, FRAME_WIDTH):
        smoothed[x] = min(smoothed[x - 1] + 1, max(smoothed[x - 1] - 1, smoothed[x]))
    return smoothed


def make_motion_upper(frame: Image.Image, direction: str) -> Image.Image:
    rgba = frame.convert("RGBA")
    seam = find_waist_seam(rgba, direction)
    pixels = rgba.load()
    for y in range(FRAME_HEIGHT):
        for x in range(FRAME_WIDTH):
            if y > seam[x]:
                pixels[x, y] = (0, 0, 0, 0)
    return rgba


def is_torso_cloth(pixel: tuple[int, int, int, int]) -> bool:
    red, green, blue, alpha = pixel
    return bool(
        alpha
        and blue > red + 5
        and blue >= green - 5
        and blue < 110
        and not is_waist_brown(pixel)
    )


def align_motion_upper(
    frame: Image.Image,
    direction: str,
    target_center_x: int = MOTION_TORSO_CENTER_X,
) -> tuple[Image.Image, int]:
    """Center each attack torso over its moving lower body without resampling pixels."""
    waist_y = DIRECTION_WAIST_REFERENCE_ROWS[direction]
    aligned = frame
    total_offset_x = 0
    for _ in range(MOTION_TORSO_MAX_X_SHIFT):
        pixels = aligned.load()
        row_centers: list[int] = []
        for y in range(
            max(0, waist_y - MOTION_TORSO_ROWS_ABOVE_WAIST),
            max(0, waist_y - MOTION_TORSO_ROWS_BEFORE_BELT),
        ):
            torso_x = [
                x
                for x in range(MOTION_TORSO_X_MIN, MOTION_TORSO_X_MAX + 1)
                if is_torso_cloth(pixels[x, y])
            ]
            if len(torso_x) >= 3:
                row_centers.append(median(torso_x))

        if not row_centers:
            break

        torso_center = median(row_centers)
        step_x = round(target_center_x - torso_center)
        if step_x == 0:
            break

        target_offset_x = max(
            -MOTION_TORSO_MAX_X_SHIFT,
            min(MOTION_TORSO_MAX_X_SHIFT, total_offset_x + step_x),
        )
        step_x = target_offset_x - total_offset_x
        if step_x == 0:
            break

        shifted = Image.new("RGBA", frame.size, (0, 0, 0, 0))
        shifted.alpha_composite(aligned, (step_x, 0))
        aligned = shifted
        total_offset_x = target_offset_x

    return aligned, total_offset_x


def make_player_lower_body(frame: Image.Image, direction: str) -> Image.Image:
    rgba = frame.convert("RGBA")
    lower_start_y = PLAYER_LOWER_START_Y_BY_DIRECTION[direction]
    skin_mask = skin_and_outline_mask(rgba, lower_start_y, PLAYER_FRAME_HEIGHT)
    source = rgba.copy()
    pixels = rgba.load()
    source_pixels = source.load()
    waist_hand_holes: list[tuple[int, int]] = []
    for y in range(PLAYER_FRAME_HEIGHT):
        for x in range(PLAYER_FRAME_WIDTH):
            if y < lower_start_y:
                pixels[x, y] = (0, 0, 0, 0)
                continue

            if (
                y < PLAYER_LOWER_WAIST_CLEANUP_END_Y
                and (x < PLAYER_LOWER_CORE_X_MIN or x > PLAYER_LOWER_CORE_X_MAX)
            ):
                pixels[x, y] = (0, 0, 0, 0)
                continue

            if skin_mask[y][x]:
                source_pixel = source_pixels[x, y]
                is_waist_core = (
                    y < PLAYER_LOWER_WAIST_CLEANUP_END_Y
                    and PLAYER_LOWER_CORE_X_MIN <= x <= PLAYER_LOWER_CORE_X_MAX
                )
                if is_waist_core and is_skin_tone(source_pixel):
                    # Hands overlap the belt in some directions. Replace skin with
                    # nearby fabric so removing the duplicate hand cannot open a hole.
                    waist_hand_holes.append((x, y))
                elif not (is_waist_core and not is_skin_tone(source_pixel)):
                    pixels[x, y] = (0, 0, 0, 0)

    for x, y in waist_hand_holes:
        replacement = nearby_garment_pixel(source, x, y)
        pixels[x, y] = replacement if replacement else (0, 0, 0, 0)

    # Once the old sleeves are cut from the waist band, remove the tiny detached
    # hand/arm fragments they leave behind. Keep every component that reaches
    # the lower legs so lifted steps remain intact.
    visited: set[tuple[int, int]] = set()
    for start_y in range(lower_start_y, PLAYER_FRAME_HEIGHT):
        for start_x in range(PLAYER_FRAME_WIDTH):
            start = (start_x, start_y)
            if not pixels[start_x, start_y][3] or start in visited:
                continue

            component: list[tuple[int, int]] = []
            queue = deque([start])
            visited.add(start)
            while queue:
                x, y = queue.popleft()
                component.append((x, y))
                for offset_y in (-1, 0, 1):
                    for offset_x in (-1, 0, 1):
                        neighbor_x = x + offset_x
                        neighbor_y = y + offset_y
                        neighbor = (neighbor_x, neighbor_y)
                        if (
                            offset_x == 0 and offset_y == 0
                            or neighbor in visited
                            or not 0 <= neighbor_x < PLAYER_FRAME_WIDTH
                            or not lower_start_y <= neighbor_y < PLAYER_FRAME_HEIGHT
                            or not pixels[neighbor_x, neighbor_y][3]
                        ):
                            continue
                        visited.add(neighbor)
                        queue.append(neighbor)

            component_bottom = max(y for _, y in component)
            component_top = min(y for _, y in component)
            is_small_waist_fragment = (
                len(component) <= 6
                and component_top <= lower_start_y + 6
                and component_bottom < PLAYER_LOWER_MIN_LEG_BOTTOM_Y
            )
            if is_small_waist_fragment:
                for x, y in component:
                    pixels[x, y] = (0, 0, 0, 0)
    return rgba


def calculate_walk_phase_alignment(
    lower_atlas: Image.Image,
    direction_order: tuple[str, ...],
) -> tuple[dict[str, int], dict[str, list[int]]]:
    """Measure the waist core in each walk frame and return pixel-only offsets."""
    baseline_centers: dict[str, int] = {}
    phase_offsets: dict[str, list[int]] = {}

    for direction_index, direction in enumerate(direction_order):
        lower_start_y = PLAYER_LOWER_START_Y_BY_DIRECTION[direction]
        centers: list[int | None] = []
        for phase in range(9):
            frame = lower_atlas.crop((
                direction_index * PLAYER_FRAME_WIDTH,
                phase * PLAYER_FRAME_HEIGHT,
                (direction_index + 1) * PLAYER_FRAME_WIDTH,
                (phase + 1) * PLAYER_FRAME_HEIGHT,
            ))
            pixels = frame.load()
            row_centers: list[int] = []
            for y in range(lower_start_y, min(PLAYER_FRAME_HEIGHT, lower_start_y + 13)):
                torso_x = [
                    x
                    for x in range(PLAYER_LOWER_CORE_X_MIN, PLAYER_LOWER_CORE_X_MAX + 1)
                    if is_torso_cloth(pixels[x, y])
                ]
                if len(torso_x) >= 4:
                    row_centers.append(median(torso_x))
            centers.append(median(row_centers) if row_centers else None)

        valid_centers = [center for center in centers if center is not None]
        baseline = median(valid_centers) if valid_centers else PLAYER_FRAME_WIDTH // 2
        baseline_centers[direction] = baseline
        phase_offsets[direction] = [
            max(
                -MOTION_BLEND_MAX_PHASE_X_SHIFT,
                min(
                    MOTION_BLEND_MAX_PHASE_X_SHIFT,
                    round((center if center is not None else baseline) - baseline),
                ),
            )
            for center in centers
        ]

    return baseline_centers, phase_offsets


def write_motion_blend_layers(
    project_root: Path,
    direction_order: tuple[str, ...],
    frames_by_direction: dict[str, list[Image.Image]],
) -> tuple[dict[str, list[int]], dict[str, int], dict[str, list[int]]]:
    character_path = project_root / "public/assets/character/generated/pixel-native/player.png"
    if not character_path.is_file():
        raise FileNotFoundError(f"Missing player spritesheet required for movement blend: {character_path}")

    player = Image.open(character_path).convert("RGBA")
    expected_size = (PLAYER_FRAME_WIDTH * len(direction_order), PLAYER_FRAME_HEIGHT * 9)
    if player.size != expected_size:
        raise ValueError(f"Player spritesheet must be {expected_size[0]}x{expected_size[1]}, got {player.size}.")

    lower_atlas = Image.new("RGBA", expected_size, (0, 0, 0, 0))
    for phase in range(9):
        for direction_index in range(len(direction_order)):
            box = (
                direction_index * PLAYER_FRAME_WIDTH,
                phase * PLAYER_FRAME_HEIGHT,
                (direction_index + 1) * PLAYER_FRAME_WIDTH,
                (phase + 1) * PLAYER_FRAME_HEIGHT,
            )
            lower_atlas.alpha_composite(make_player_lower_body(player.crop(box), direction_order[direction_index]), (box[0], box[1]))

    waist_centers, walk_phase_offsets = calculate_walk_phase_alignment(lower_atlas, direction_order)
    upper_atlas = Image.new("RGBA", (FRAME_WIDTH * FRAME_COUNT, FRAME_HEIGHT * len(direction_order)), (0, 0, 0, 0))
    horizontal_offsets: dict[str, list[int]] = {}
    for row, direction in enumerate(direction_order):
        horizontal_offsets[direction] = []
        target_center_x = MOTION_TORSO_CENTER_X + waist_centers[direction] - PLAYER_FRAME_WIDTH // 2
        for column, frame in enumerate(frames_by_direction[direction]):
            upper = make_motion_upper(frame, direction)
            upper, offset_x = align_motion_upper(upper, direction, target_center_x)
            horizontal_offsets[direction].append(offset_x)
            upper_atlas.alpha_composite(upper, (column * FRAME_WIDTH, row * FRAME_HEIGHT))

    combo_dir = project_root / "public/assets/combat/punch-combo"
    combo_dir.mkdir(parents=True, exist_ok=True)
    upper_atlas.save(combo_dir / "punch-combo-motion-upper.png", optimize=True)
    lower_path = project_root / "public/assets/character/generated/pixel-native/player-lower-body.png"
    lower_atlas.save(lower_path, optimize=True)
    lower_manifest = {
        "schema": "blackclover.player-motion-layers.v1",
        "atlas": lower_path.name,
        "frameSize": [PLAYER_FRAME_WIDTH, PLAYER_FRAME_HEIGHT],
        "directionCount": len(direction_order),
        "movementPhases": 9,
        "directionOrder": list(direction_order),
        "groundAnchor": {"x": PLAYER_FRAME_WIDTH / 2, "y": PLAYER_GROUND_Y},
        "waistSeam": "attack waistband continues into walking trousers with a two-pixel overlap",
        "sourceLowerStartYByDirection": PLAYER_LOWER_START_Y_BY_DIRECTION,
        "seamOverlapPixels": MOTION_BLEND_OVERLAP_PIXELS,
        "waistReferenceRows": DIRECTION_WAIST_REFERENCE_ROWS,
        "lowerBodyMask": "waist and leg texture preserved; detached side hand/arm fragments removed",
        "waistCoreCenterByDirection": waist_centers,
        "walkPhaseHorizontalOffsetsByDirection": walk_phase_offsets,
        "walkPhaseAlignment": "upper follows the measured waist core in each locomotion phase; pixel offsets only",
        "skinAndOutlineRemoved": True,
        "resampler": "none",
    }
    (lower_path.with_suffix(".json")).write_text(
        json.dumps(lower_manifest, ensure_ascii=False, indent=2) + "\n",
        encoding="utf-8",
    )
    return horizontal_offsets, waist_centers, walk_phase_offsets


def remove_green_screen(frame: Image.Image) -> Image.Image:
    rgba = frame.convert("RGBA")
    pixels = rgba.load()
    for y in range(rgba.height):
        for x in range(rgba.width):
            red, green, blue, alpha = pixels[x, y]
            if alpha and green >= 145 and green - red >= 65 and green - blue >= 60:
                pixels[x, y] = (0, 0, 0, 0)
    if rgba.getchannel("A").getbbox() is None:
        raise ValueError("A combo frame became empty after removing its green screen.")
    return rgba


def write_aligned_motion_sheet(
    project_root: Path,
    direction_order: tuple[str, ...],
    upper_horizontal_offsets: dict[str, list[int]],
    waist_centers: dict[str, int],
    walk_phase_offsets: dict[str, list[int]],
) -> None:
    """Export every attack/walk blend for visual review at native pixel size."""
    upper_atlas = Image.open(
        project_root / "public/assets/combat/punch-combo/punch-combo-motion-upper.png"
    ).convert("RGBA")
    full_attack_atlas = Image.open(
        project_root / "public/assets/combat/punch-combo/punch-combo-directions.png"
    ).convert("RGBA")
    lower_atlas = Image.open(
        project_root / "public/assets/character/generated/pixel-native/player-lower-body.png"
    ).convert("RGBA")
    sheet = Image.new(
        "RGBA",
        (FRAME_WIDTH * FRAME_COUNT, FRAME_HEIGHT * len(direction_order) * 9),
        (0, 0, 0, 0),
    )

    for direction_index, direction in enumerate(direction_order):
        for phase in range(9):
            row = direction_index * 9 + phase
            lower_frame = lower_atlas.crop((
                direction_index * PLAYER_FRAME_WIDTH,
                phase * PLAYER_FRAME_HEIGHT,
                (direction_index + 1) * PLAYER_FRAME_WIDTH,
                (phase + 1) * PLAYER_FRAME_HEIGHT,
            ))
            for attack_frame in range(FRAME_COUNT):
                cell = Image.new("RGBA", (FRAME_WIDTH, FRAME_HEIGHT), (0, 0, 0, 0))
                if phase == 0:
                    # Idle attacks use the complete supplied sprite, with no cut seam.
                    cell = full_attack_atlas.crop((
                        attack_frame * FRAME_WIDTH,
                        direction_index * FRAME_HEIGHT,
                        (attack_frame + 1) * FRAME_WIDTH,
                        (direction_index + 1) * FRAME_HEIGHT,
                    ))
                else:
                    cell.alpha_composite(lower_frame, (32, ATTACK_TO_PLAYER_Y_OFFSET))
                    upper_frame = upper_atlas.crop((
                        attack_frame * FRAME_WIDTH,
                        direction_index * FRAME_HEIGHT,
                        (attack_frame + 1) * FRAME_WIDTH,
                        (direction_index + 1) * FRAME_HEIGHT,
                    ))
                    cell.alpha_composite(upper_frame, (walk_phase_offsets[direction][phase], 0))
                sheet.alpha_composite(cell, (attack_frame * FRAME_WIDTH, row * FRAME_HEIGHT))

    report_dir = project_root / "reports"
    report_dir.mkdir(parents=True, exist_ok=True)
    report_path = report_dir / "punch-combo-with-walk-aligned.png"
    sheet.save(report_path, optimize=True)
    report_manifest = {
        "schema": "blackclover.manual-punch-walk-sheet.v1",
        "file": report_path.name,
        "pixelSize": list(sheet.size),
        "cellSize": [FRAME_WIDTH, FRAME_HEIGHT],
        "columns": FRAME_COUNT,
        "rows": len(direction_order) * 9,
        "directionOrder": list(direction_order),
        "walkPhasesPerDirection": 9,
        "rowOrder": "direction order, then walk phase 0 through 8",
        "attackFrameOrder": "frame 0 through 15, left to right",
        "walkLayerOffsetInAttackCell": [32, ATTACK_TO_PLAYER_Y_OFFSET],
        "upperHorizontalOffsetsByDirection": upper_horizontal_offsets,
        "waistCoreCenterByDirection": waist_centers,
        "walkPhaseHorizontalOffsetsByDirection": walk_phase_offsets,
        "stationaryAttackFrames": "original full-body attack frame; no waist split",
        "resampling": "none; original pixel scale retained",
    }
    (report_path.with_suffix(".json")).write_text(
        json.dumps(report_manifest, ensure_ascii=False, indent=2) + "\n",
        encoding="utf-8",
    )


def read_direction(source_dir: Path, direction: str) -> list[Image.Image]:
    path = source_dir / f"Idle_v3_two_punch_combo_{direction}.gif"
    if not path.is_file():
        raise FileNotFoundError(f"Missing supplied direction: {path}")

    gif = Image.open(path)
    if gif.size != (FRAME_WIDTH, FRAME_HEIGHT):
        raise ValueError(f"{path.name}: expected 100x100, got {gif.size}.")
    frames = [remove_green_screen(frame.copy()) for frame in ImageSequence.Iterator(gif)]
    if len(frames) != FRAME_COUNT:
        raise ValueError(f"{path.name}: expected 16 frames, got {len(frames)}.")
    return frames


def main() -> None:
    project_root = Path(__file__).resolve().parents[1]
    source_dir = project_root / "public/assets/combat/punch-combo/source"
    output_dir = project_root / "public/assets/combat/punch-combo"

    frames_by_direction = {
        direction: read_direction(source_dir, direction)
        for direction in SOURCE_DIRECTIONS
    }
    atlas = Image.new(
        "RGBA",
        (FRAME_WIDTH * FRAME_COUNT, FRAME_HEIGHT * len(DIRECTION_ORDER)),
        (0, 0, 0, 0),
    )
    for row, direction in enumerate(DIRECTION_ORDER):
        for column, frame in enumerate(frames_by_direction[direction]):
            atlas.alpha_composite(frame, (column * FRAME_WIDTH, row * FRAME_HEIGHT))

    horizontal_offsets, waist_centers, walk_phase_offsets = write_motion_blend_layers(
        project_root,
        DIRECTION_ORDER,
        frames_by_direction,
    )
    write_aligned_motion_sheet(
        project_root,
        DIRECTION_ORDER,
        horizontal_offsets,
        waist_centers,
        walk_phase_offsets,
    )

    atlas_path = output_dir / "punch-combo-directions.png"
    atlas.save(atlas_path, optimize=True)
    manifest = {
        "schema": "blackclover.punch-combo.v1",
        "atlas": atlas_path.name,
        "frameSize": [FRAME_WIDTH, FRAME_HEIGHT],
        "frameCount": FRAME_COUNT,
        "directionOrder": list(DIRECTION_ORDER),
        "groundAnchor": {"x": FRAME_WIDTH / 2, "y": 85},
        "motionBlend": {
            "upperAtlas": "punch-combo-motion-upper.png",
            "lowerBodyAtlas": "../../character/generated/pixel-native/player-lower-body.png",
            "waistSeam": "attack waistband continues into walking trousers with a two-pixel overlap",
            "waistReferenceRows": DIRECTION_WAIST_REFERENCE_ROWS,
            "seamOverlapPixels": MOTION_BLEND_OVERLAP_PIXELS,
            "attackHandsKeptWithSleevesAboveWaist": True,
            "walkingHandPixelsRemoved": True,
            "upperHorizontalOffsetsByDirection": horizontal_offsets,
            "waistCoreCenterByDirection": waist_centers,
            "walkPhaseHorizontalOffsetsByDirection": walk_phase_offsets,
            "walkPhaseAlignment": "upper follows the measured waist core in each locomotion phase; pixel offsets only",
            "upperAlignment": "torso center registered to moving lower body; pixel offsets only",
        },
        "sourceDurationMs": 200,
        "gameFrameRate": 30,
        "hitFramesZeroBased": [3, 6],
        "sources": {
            direction: f"supplied-gif:Idle_v3_two_punch_combo_{direction}.gif"
            for direction in DIRECTION_ORDER
        },
        "key": {"color": "#00ff00", "method": "pixel color key", "resampler": "none"},
    }
    (output_dir / "punch-combo-directions.json").write_text(
        json.dumps(manifest, ensure_ascii=False, indent=2) + "\n",
        encoding="utf-8",
    )
    print(f"Packed {FRAME_COUNT * len(DIRECTION_ORDER)} unscaled combo frames to {atlas_path}.")

    stationary_source_dir = output_dir / "stationary-source"
    stationary_frames = {
        direction: read_direction(stationary_source_dir, direction)
        for direction in SOURCE_DIRECTIONS
    }
    stationary_atlas = Image.new(
        "RGBA",
        (FRAME_WIDTH * FRAME_COUNT, FRAME_HEIGHT * len(DIRECTION_ORDER)),
        (0, 0, 0, 0),
    )
    for row, direction in enumerate(DIRECTION_ORDER):
        for column, frame in enumerate(stationary_frames[direction]):
            stationary_atlas.alpha_composite(frame, (column * FRAME_WIDTH, row * FRAME_HEIGHT))

    stationary_atlas_path = output_dir / "punch-combo-stationary-directions.png"
    stationary_atlas.save(stationary_atlas_path, optimize=True)
    stationary_manifest = {
        "schema": "blackclover.punch-combo-stationary.v1",
        "atlas": stationary_atlas_path.name,
        "frameSize": [FRAME_WIDTH, FRAME_HEIGHT],
        "frameCount": FRAME_COUNT,
        "directionOrder": list(DIRECTION_ORDER),
        "groundAnchor": {"x": FRAME_WIDTH / 2, "y": 85},
        "sourceDurationMs": 200,
        "gameFrameRate": 30,
        "hitFramesZeroBased": [3, 6],
        "sources": {
            direction: f"supplied-stationary-gif:Idle_v3_two_punch_combo_{direction}.gif"
            for direction in DIRECTION_ORDER
        },
        "key": {"color": "#00ff00", "method": "pixel color key", "resampler": "none"},
    }
    (output_dir / "punch-combo-stationary-directions.json").write_text(
        json.dumps(stationary_manifest, ensure_ascii=False, indent=2) + "\n",
        encoding="utf-8",
    )
    print(f"Packed {FRAME_COUNT * len(DIRECTION_ORDER)} stationary frames to {stationary_atlas_path}.")


if __name__ == "__main__":
    main()
