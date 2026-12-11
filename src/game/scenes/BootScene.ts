import Phaser from 'phaser';
import { BIOMES } from '../config/biomes';
import { FLOOR_SOURCE_TILES, FLOOR_VARIANT_COUNT, LAND_BIOME_ORDER, TILESET_TILE_SIZE } from '../config/tileset-map';
import { CHARACTER_FRAME_HEIGHT, CHARACTER_FRAME_WIDTH } from '../systems/characterSpriteRegistration';

const SCENERY_ASSET_KEYS = [
  'bush-dry',
  'bush',
  'rock-gray',
  'rock-small',
  'rock',
  'tree-brown-pine',
  'tree-dark',
  'tree-dry',
  'tree-frost-pine',
  'tree-green',
  'tree-orange',
  'tree-pine',
  'tree-red-pine',
  'tree-sapling',
  'tree-yellow',
] as const;

export class BootScene extends Phaser.Scene {
  constructor() {
    super('BootScene');
  }

  preload(): void {
    this.load.image('water-tiles', '/assets/tilesets/Water_tiles.png');
    this.load.image('floor-tiles', '/assets/tilesets/Floors_Tiles.png');
    this.load.image('footprint', '/assets/effects/footprint.png');
    for (const key of SCENERY_ASSET_KEYS) {
      this.load.image(key, `/assets/generated/directional-props/${key}.png`);
    }

    this.load.spritesheet('player', '/assets/character/generated/pixel-native/player.png', { frameWidth: CHARACTER_FRAME_WIDTH, frameHeight: CHARACTER_FRAME_HEIGHT });
    this.load.spritesheet('player-lower-body', '/assets/character/generated/pixel-native/player-lower-body.png', { frameWidth: CHARACTER_FRAME_WIDTH, frameHeight: CHARACTER_FRAME_HEIGHT });
    this.load.json('player-lower-body-metadata', '/assets/character/generated/pixel-native/player-lower-body.json');
    this.load.spritesheet('bandits', '/assets/character/generated/pixel-native/bandits.png', { frameWidth: CHARACTER_FRAME_WIDTH, frameHeight: CHARACTER_FRAME_HEIGHT });
    this.load.spritesheet('village-leader', '/assets/character/generated/pixel-native/village-leader.png', { frameWidth: CHARACTER_FRAME_WIDTH, frameHeight: CHARACTER_FRAME_HEIGHT });
    this.load.spritesheet('fx-swing', '/assets/combat/sword-slash.png', { frameWidth: 32, frameHeight: 32 });
    this.load.spritesheet('fx-impact', '/assets/combat/critical-hit.png', { frameWidth: 32, frameHeight: 32 });
    this.load.spritesheet('fx-shockwave', '/assets/combat/shockwave.png', { frameWidth: 32, frameHeight: 32 });
    this.load.spritesheet('punch-directions', '/assets/combat/punch/punch-directions.png', { frameWidth: 100, frameHeight: 100 });
    this.load.spritesheet('punch-combo-directions', '/assets/combat/punch-combo/punch-combo-directions.png', { frameWidth: 100, frameHeight: 100 });
    this.load.spritesheet('punch-combo-stationary-directions', '/assets/combat/punch-combo/punch-combo-stationary-directions.png', { frameWidth: 100, frameHeight: 100 });
    this.load.spritesheet('punch-combo-motion-upper', '/assets/combat/punch-combo/punch-combo-motion-upper.png', { frameWidth: 100, frameHeight: 100 });
  }

  create(): void {
    const startGame = (): void => {
      this.createBiomeFloorAtlas();
      this.scene.start('TerrainScene');
    };

    void Promise.all([
      document.fonts.load('12px "DungeonFont"'),
      document.fonts.load('12px "BoldPixels"'),
    ]).then(startGame, startGame);
  }

  /**
   * Constrói o atlas com os tiles de piso autênticos de Floors_Tiles.png,
   * preservando fielmente a paleta de cores original da pixel art.
   */
  private createBiomeFloorAtlas(): void {
    const tileSize = TILESET_TILE_SIZE;
    const source = this.textures.get('floor-tiles').getSourceImage() as HTMLImageElement;
    const textureKey = 'biome-floors';
    if (this.textures.exists(textureKey)) this.textures.remove(textureKey);

    const atlasWidth = tileSize * LAND_BIOME_ORDER.length * FLOOR_VARIANT_COUNT;
    const texture = this.textures.createCanvas(textureKey, atlasWidth, tileSize);
    if (!texture) return;

    const context = texture.getContext();
    const scratch = document.createElement('canvas');
    scratch.width = tileSize;
    scratch.height = tileSize;
    const scratchContext = scratch.getContext('2d', { willReadFrequently: true });

    LAND_BIOME_ORDER.forEach((biomeId, biomeIndex) => {
      const biome = BIOMES[biomeId];
      const material = biome.floorMaterial;
      if (!material) return;
      const sources = FLOOR_SOURCE_TILES[material];

      for (let variant = 0; variant < FLOOR_VARIANT_COUNT; variant++) {
        const destinationTile = biomeIndex * FLOOR_VARIANT_COUNT + variant;

        if (material === 'stone' && scratchContext) {
          // O usuário solicitou: "esse tile escuro de tijolos não deve ser um tile usado como terra, use o tile da areia e troque de cor para isso."
          // Usamos a textura orgânica da areia recolorida para tons rochosos/ardósia, eliminando os tijolos artificiais.
          const [sandCol, sandRow] = FLOOR_SOURCE_TILES['sand'][variant];
          scratchContext.clearRect(0, 0, tileSize, tileSize);
          scratchContext.drawImage(
            source,
            sandCol * tileSize, sandRow * tileSize, tileSize, tileSize,
            0, 0, tileSize, tileSize,
          );
          const imgData = scratchContext.getImageData(0, 0, tileSize, tileSize);
          const d = imgData.data;
          for (let i = 0; i < d.length; i += 4) {
            const lum = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
            const diff = (lum - 215) * 1.6;
            d[i] = Math.max(0, Math.min(255, Math.round(116 + diff)));
            d[i + 1] = Math.max(0, Math.min(255, Math.round(116 + diff)));
            d[i + 2] = Math.max(0, Math.min(255, Math.round(114 + diff)));
          }
          scratchContext.putImageData(imgData, 0, 0);
          context.drawImage(scratch, destinationTile * tileSize, 0);
        } else {
          const [sourceColumn, sourceRow] = sources[variant];
          context.drawImage(
            source,
            sourceColumn * tileSize, sourceRow * tileSize, tileSize, tileSize,
            destinationTile * tileSize, 0, tileSize, tileSize,
          );
        }
      }
    });

    texture.refresh();
  }
}
