import type { MinimapActorPosition, MinimapMarker, MinimapSnapshot } from '../types/minimap';

export interface MinimapSystemOptions {
  gridSize?: number;
  radiusTiles?: number;
  recenterAfterTiles?: number;
  refreshAfterMs?: number;
}

export class MinimapSystem {
  readonly gridSize: number;
  private readonly radiusTiles: number;
  private readonly recenterAfterTiles: number;
  private readonly refreshAfterMs: number;
  private readonly sampleGroundColor: (tileX: number, tileY: number) => string;
  private mapCenter: { x: number; y: number } | null = null;
  private lastRefreshAt = 0;
  private cells: string[] = [];

  constructor(
    sampleGroundColor: (tileX: number, tileY: number) => string,
    options: MinimapSystemOptions = {},
  ) {
    this.sampleGroundColor = sampleGroundColor;
    this.gridSize = options.gridSize ?? 9;
    this.radiusTiles = options.radiusTiles ?? 30;
    this.recenterAfterTiles = options.recenterAfterTiles ?? 7;
    this.refreshAfterMs = options.refreshAfterMs ?? 5000;
  }

  getSnapshot(
    playerX: number,
    playerY: number,
    actors: readonly MinimapActorPosition[],
    now: number,
    headingDegrees: number,
  ): MinimapSnapshot {
    this.refreshMapIfNeeded(playerX, playerY, now);
    const markers: MinimapMarker[] = [
      this.toMarker('player', 'player', playerX, playerY, headingDegrees),
    ];

    for (const actor of actors) {
      const marker = this.toMarker(actor.id, actor.kind, actor.x, actor.y);
      if (marker.x >= 0 && marker.x <= 100 && marker.y >= 0 && marker.y <= 100) {
        markers.push(marker);
      }
    }

    return { gridSize: this.gridSize, cells: [...this.cells], markers };
  }

  private refreshMapIfNeeded(playerX: number, playerY: number, now: number): void {
    const movedFromCenter = this.mapCenter
      ? Math.hypot(playerX - this.mapCenter.x, playerY - this.mapCenter.y) >= this.recenterAfterTiles
      : true;
    if (!movedFromCenter && now - this.lastRefreshAt < this.refreshAfterMs) return;

    this.mapCenter = { x: playerX, y: playerY };
    this.lastRefreshAt = now;
    const nextCells: string[] = [];
    const denominator = Math.max(1, this.gridSize - 1);
    for (let row = 0; row < this.gridSize; row++) {
      for (let column = 0; column < this.gridSize; column++) {
        const tileX = playerX + ((column / denominator) * 2 - 1) * this.radiusTiles;
        const tileY = playerY + ((row / denominator) * 2 - 1) * this.radiusTiles;
        nextCells.push(this.sampleGroundColor(tileX, tileY));
      }
    }
    this.cells = nextCells;
  }

  private toMarker(
    id: string,
    kind: MinimapMarker['kind'],
    x: number,
    y: number,
    headingDegrees?: number,
  ): MinimapMarker {
    const center = this.mapCenter ?? { x, y };
    return {
      id,
      kind,
      x: 50 + ((x - center.x) / this.radiusTiles) * 50,
      y: 50 + ((y - center.y) / this.radiusTiles) * 50,
      ...(headingDegrees === undefined ? {} : { headingDegrees }),
    };
  }
}
