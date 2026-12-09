from pathlib import Path
from PIL import Image, ImageFilter, ImageOps

ROOT = Path(__file__).resolve().parents[1]
DEST = ROOT / "public" / "assets" / "ui" / "skills"
SOURCES = {
    "punch": (ROOT / ".forge" / "punch.png", "soco.png"),
    "fulguro-punch": (ROOT / ".forge" / "fulguro-punch.png", "gancho.png"),
    "high-kick": (ROOT / ".forge" / "high-kick.png", "chute.png"),
    "fist": (ROOT / ".forge" / "fist.png", "uppercut.png"),
    "hammer-break": (ROOT / ".forge" / "hammer-break.png", "martelo.png"),
}


def prepare_icon(source: Path, output: Path) -> None:
    image = Image.open(source).convert("RGBA")
    alpha = image.getchannel("A")
    bounds = alpha.getbbox()
    if not bounds:
        raise ValueError(f"Ícone vazio: {source}")

    image = image.crop(bounds)
    image.thumbnail((22, 22), Image.Resampling.NEAREST)
    alpha = image.getchannel("A")
    mask = alpha.point(lambda value: 255 if value >= 96 else 0)
    framed = Image.new("RGBA", (32, 32), (0, 0, 0, 0))
    x = (32 - image.width) // 2
    y = (32 - image.height) // 2
    mask_canvas = Image.new("L", (32, 32), 0)
    mask_canvas.paste(mask, (x, y))
    outline = mask_canvas.filter(ImageFilter.MaxFilter(3))
    framed.paste((42, 35, 37, 255), (0, 0, 32, 32), outline)
    framed.paste((239, 210, 126, 255), (0, 0, 32, 32), mask_canvas)
    framed.save(output)


DEST.mkdir(parents=True, exist_ok=True)
for source_name, (source_path, output_name) in SOURCES.items():
    prepare_icon(source_path, DEST / output_name)
    print(f"{source_name} -> {output_name}")
