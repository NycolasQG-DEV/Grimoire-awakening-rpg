from pathlib import Path
from PIL import Image


ROOT = Path(__file__).resolve().parents[1]
ATLAS = ROOT / 'public/assets/ui/source/UI.png'
OUTPUT = ROOT / 'public/assets/ui/generated'

# Crops map to individual sprites in the supplied UI pack.
SPRITES = {
    'panel-blue.png': (16, 16, 64, 64),
    'panel-parchment.png': (288, 16, 336, 64),
    'panel-light.png': (16, 80, 64, 128),
    'meter-frame.png': (769, 66, 815, 78),
    'icon-heart.png': (496, 16, 512, 31),
    'icon-lightning.png': (642, 80, 654, 96),
    'icon-shield.png': (688, 80, 704, 96),
}


def main() -> None:
    atlas = Image.open(ATLAS).convert('RGBA')
    OUTPUT.mkdir(parents=True, exist_ok=True)
    for filename, bounds in SPRITES.items():
        sprite = atlas.crop(bounds)
        if filename == 'meter-frame.png':
            # Keep the atlas border but clear its opaque center so live color fills show through.
            for y in range(3, 9):
                for x in range(5, 42):
                    sprite.putpixel((x, y), (0, 0, 0, 0))
        sprite.save(OUTPUT / filename)
    print(f'Prepared {len(SPRITES)} UI sprites in {OUTPUT}')


if __name__ == '__main__':
    main()
