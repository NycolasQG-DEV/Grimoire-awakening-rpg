export const DEFAULT_LIGHT_ANGLE = 0.68;

export interface Point2D {
  x: number;
  y: number;
}

export interface ShadowBridgeInput {
  lightAngle: number;
  cameraRotation: number;
  baseScale: number;
  heightFactor: number;
  halfBaseWidth: number;
  trunkHalfWidth: number;
  staticShift: number;
  bridgeLength: number;
}

export interface ShadowProjection {
  staticRotation: number;
  staticScaleX: number;
  staticScaleY: number;
  staticOffsetX: number;
  staticOffsetY: number;
  contactRotation: number;
  bridgePolygon: Point2D[];
}

function cross2D(o: Point2D, a: Point2D, b: Point2D): number {
  return (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
}

/**
 * Computes the 2D convex hull (Monotone Chain) of a small point set so the
 * connecting bridge between sprite base and shadow trunk never self-intersects.
 */
export function computeConvexHull(points: readonly Point2D[]): Point2D[] {
  const sorted = [...points].sort((a, b) => (a.x !== b.x ? a.x - b.x : a.y - b.y));
  const unique: Point2D[] = [];
  for (const pt of sorted) {
    const prev = unique[unique.length - 1];
    if (!prev || Math.hypot(pt.x - prev.x, pt.y - prev.y) > 1e-4) {
      unique.push(pt);
    }
  }
  if (unique.length <= 2) return unique;

  const lower: Point2D[] = [];
  for (const pt of unique) {
    while (lower.length >= 2 && cross2D(lower[lower.length - 2], lower[lower.length - 1], pt) <= 0) {
      lower.pop();
    }
    lower.push(pt);
  }

  const upper: Point2D[] = [];
  for (let i = unique.length - 1; i >= 0; i--) {
    const pt = unique[i];
    while (upper.length >= 2 && cross2D(upper[upper.length - 2], upper[upper.length - 1], pt) <= 0) {
      upper.pop();
    }
    upper.push(pt);
  }

  return lower.slice(0, -1).concat(upper.slice(0, -1));
}

/**
 * Keeps the cast shadow silhouette strictly static in world space (`lightAngle + PI/2`)
 * and builds a tangent bridge polygon joining the camera-rotated sprite base to the shadow base.
 */
export function computeShadowProjection(input: ShadowBridgeInput): ShadowProjection {
  const {
    lightAngle,
    cameraRotation,
    baseScale,
    heightFactor,
    halfBaseWidth,
    trunkHalfWidth,
    staticShift,
    bridgeLength,
  } = input;

  const lx = Math.cos(lightAngle);
  const ly = Math.sin(lightAngle);
  const sx = -ly;
  const sy = lx;

  const bx = Math.cos(cameraRotation);
  const by = -Math.sin(cameraRotation);

  const tx = lx * bridgeLength;
  const ty = ly * bridgeLength;
  const clampedHalfB = Math.max(0.5, halfBaseWidth * 0.92);
  const clampedHalfT = Math.max(0.5, trunkHalfWidth);

  const bridgePolygon = computeConvexHull([
    { x: -bx * clampedHalfB, y: -by * clampedHalfB },
    { x: bx * clampedHalfB, y: by * clampedHalfB },
    { x: tx - sx * clampedHalfT, y: ty - sy * clampedHalfT },
    { x: tx + sx * clampedHalfT, y: ty + sy * clampedHalfT },
  ]);

  return {
    staticRotation: lightAngle + Math.PI / 2,
    staticScaleX: baseScale,
    staticScaleY: baseScale * heightFactor,
    staticOffsetX: lx * staticShift,
    staticOffsetY: ly * staticShift,
    contactRotation: -cameraRotation,
    bridgePolygon,
  };
}
