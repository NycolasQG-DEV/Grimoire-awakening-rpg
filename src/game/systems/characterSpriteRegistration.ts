import Phaser from 'phaser';

export const CHARACTER_FRAME_WIDTH = 36;
export const CHARACTER_FRAME_HEIGHT = 72;
export const CHARACTER_GROUND_LINE = 70;
export const CHARACTER_ORIGIN_X = 0.5;
export const CHARACTER_ORIGIN_Y = CHARACTER_GROUND_LINE / CHARACTER_FRAME_HEIGHT;

/** Keep every directional frame attached to the same world-space feet point. */
export function configureCharacterSprite<T extends Phaser.GameObjects.Sprite>(
  sprite: T,
  scale: number,
): T {
  return sprite.setScale(scale).setOrigin(CHARACTER_ORIGIN_X, CHARACTER_ORIGIN_Y);
}
