import Phaser from 'phaser';

export abstract class WorldActor {
  readonly id: string;
  readonly name: string;
  readonly sprite: Phaser.GameObjects.Sprite;

  constructor(id: string, name: string, sprite: Phaser.GameObjects.Sprite) {
    this.id = id;
    this.name = name;
    this.sprite = sprite;
  }

  get x(): number {
    return this.sprite.x;
  }

  get y(): number {
    return this.sprite.y;
  }

  distanceTo(x: number, y: number): number {
    return Phaser.Math.Distance.Between(this.sprite.x, this.sprite.y, x, y);
  }

  destroy(): void {
    if (this.sprite.active) {
      this.sprite.scene?.tweens.killTweensOf(this.sprite);
      this.sprite.destroy();
    }
  }
}
