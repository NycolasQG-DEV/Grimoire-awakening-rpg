export type MinimapMarkerKind = 'player' | 'npc' | 'enemy';

export interface MinimapMarker {
  id: string;
  kind: MinimapMarkerKind;
  x: number;
  y: number;
  headingDegrees?: number;
}

export interface MinimapSnapshot {
  gridSize: number;
  cells: readonly string[];
  markers: readonly MinimapMarker[];
}

export interface MinimapActorPosition {
  id: string;
  kind: Exclude<MinimapMarkerKind, 'player'>;
  x: number;
  y: number;
}
