export type PlayerDirection =
  | 'south'
  | 'south-west'
  | 'west'
  | 'north-west'
  | 'north'
  | 'north-east'
  | 'east'
  | 'south-east';

const DIRECTIONS_BY_OCTANT: readonly PlayerDirection[] = [
  'east',
  'south-east',
  'south',
  'south-west',
  'west',
  'north-west',
  'north',
  'north-east',
];

export const DIRECTIONAL_FRAME_ORDER: readonly PlayerDirection[] = [
  'south',
  'south-west',
  'west',
  'north-west',
  'north',
  'north-east',
  'east',
  'south-east',
];

export const DIRECTION_COUNT = DIRECTIONAL_FRAME_ORDER.length;

const DIRECTION_VECTORS: Record<PlayerDirection, { x: number; y: number }> = {
  east: { x: 1, y: 0 },
  'south-east': { x: Math.SQRT1_2, y: Math.SQRT1_2 },
  south: { x: 0, y: 1 },
  'south-west': { x: -Math.SQRT1_2, y: Math.SQRT1_2 },
  west: { x: -1, y: 0 },
  'north-west': { x: -Math.SQRT1_2, y: -Math.SQRT1_2 },
  north: { x: 0, y: -1 },
  'north-east': { x: Math.SQRT1_2, y: -Math.SQRT1_2 },
};

export function vectorToPlayerDirection(dx: number, dy: number): PlayerDirection {
  const angle = Math.atan2(dy, dx);
  const octant = ((Math.round(angle / (Math.PI / 4)) % 8) + 8) % 8;
  return DIRECTIONS_BY_OCTANT[octant];
}

export function worldVectorToScreenDirection(
  wx: number,
  wy: number,
  cameraRotation: number,
): PlayerDirection {
  const screen = worldDeltaToScreen(wx, wy, cameraRotation);
  return vectorToPlayerDirection(screen.x, screen.y);
}

export function getIdleFrameForDirection(dir: PlayerDirection): number {
  return DIRECTIONAL_FRAME_ORDER.indexOf(dir);
}

export function getDirectionalFrame(dir: PlayerDirection, rowOffset = 0): number {
  return Math.max(0, rowOffset) + getIdleFrameForDirection(dir);
}

export function directionToVector(dir: PlayerDirection): { x: number; y: number } {
  return DIRECTION_VECTORS[dir];
}

export function frameToVector(frame: number): { x: number; y: number } {
  const directionIndex = ((Math.floor(frame) % DIRECTION_COUNT) + DIRECTION_COUNT) % DIRECTION_COUNT;
  return DIRECTION_VECTORS[DIRECTIONAL_FRAME_ORDER[directionIndex]];
}

export function rotateVector(
  x: number,
  y: number,
  angleRad: number,
): { x: number; y: number } {
  const cos = Math.cos(angleRad);
  const sin = Math.sin(angleRad);
  return {
    x: x * cos - y * sin,
    y: x * sin + y * cos,
  };
}

export function worldDeltaToScreen(
  dx: number,
  dy: number,
  cameraRotation: number,
): { x: number; y: number } {
  const cos = Math.cos(cameraRotation);
  const sin = Math.sin(cameraRotation);
  return {
    x: dx * cos - dy * sin,
    y: dx * sin + dy * cos,
  };
}

export function screenOffsetToWorld(
  sx: number,
  sy: number,
  cameraRotation: number,
): { x: number; y: number } {
  const cos = Math.cos(cameraRotation);
  const sin = Math.sin(cameraRotation);
  return {
    x: sx * cos + sy * sin,
    y: -sx * sin + sy * cos,
  };
}

export const SCREEN_DEPTH_OFFSET = 300_000;

export function computeScreenDepth(
  worldX: number,
  worldY: number,
  cameraRotation: number,
): number {
  return SCREEN_DEPTH_OFFSET + worldX * Math.sin(cameraRotation) + worldY * Math.cos(cameraRotation);
}

export function computeRelativeMoveVector(
  facingX: number,
  facingY: number,
  forwardInput: number,
  strafeInput: number,
): { moveX: number; moveY: number } {
  if (forwardInput === 0 && strafeInput === 0) {
    return { moveX: 0, moveY: 0 };
  }

  const facingLen = Math.hypot(facingX, facingY) || 1;
  const fx = facingX / facingLen;
  const fy = facingY / facingLen;
  const rx = -fy;
  const ry = fx;

  const inputLen = Math.hypot(forwardInput, strafeInput) || 1;
  const fwd = forwardInput / inputLen;
  const str = strafeInput / inputLen;

  return {
    moveX: fx * fwd + rx * str,
    moveY: fy * fwd + ry * str,
  };
}
