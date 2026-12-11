import type { PlayerDirection } from '../systems/movementControls';

export interface AttackPresentation {
  textureKey: string;
  stationaryTextureKey?: string;
  motionBlend?: {
    overlayTextureKey: string;
    lowerBodyTextureKey: string;
  };
  animationKeyPrefix?: string;
  framesPerDirection: number;
  animationFrameRate?: number;
  animationFrames: readonly number[];
  impactFrameIndices: readonly number[];
  durationMs: number;
  lockMovement: boolean;
  charge?: {
    holdFrameIndex: number;
    maxChargeMs: number;
    maxRangeBonus: number;
    minimumKnockbackForce: number;
    maximumKnockbackForce: number;
    maximumKnockbackDistance: number;
    postReleaseHoldFrameIndex: number;
    postReleaseHoldMs: number;
  };
  shockwave?: {
    travelDistance: number;
    durationMs: number;
    startScale: number;
    endScale: number;
  };
  cameraShake: {
    durationMs: number;
    intensityX: number;
    intensityY: number;
    force?: boolean;
    fadeOut?: boolean;
  };
}

const Z_PUNCH_SHAKE = {
  durationMs: 1000,
  intensityX: 0.006,
  intensityY: 0.0075,
  force: true,
  fadeOut: true,
};

const MOUSE_PUNCH_SHAKE = {
  durationMs: 40,
  intensityX: 0.0006,
  intensityY: 0.0007,
};

export const BASIC_PUNCH_VARIANTS = ['basic-punch-right', 'basic-punch-left'] as const;
export type BasicPunchVariantId = typeof BASIC_PUNCH_VARIANTS[number];

const BASIC_PUNCH_FOLLOWUPS: Readonly<Record<BasicPunchVariantId, BasicPunchVariantId>> = {
  'basic-punch-right': 'basic-punch-left',
  'basic-punch-left': 'basic-punch-right',
};

export function chooseBasicPunchVariant(random = Math.random): BasicPunchVariantId {
  const index = Math.floor(random() * BASIC_PUNCH_VARIANTS.length);
  return BASIC_PUNCH_VARIANTS[index] ?? BASIC_PUNCH_VARIANTS[0];
}

export function getBasicPunchComboFollowup(first: BasicPunchVariantId): BasicPunchVariantId {
  return BASIC_PUNCH_FOLLOWUPS[first];
}

export const ATTACK_PRESENTATIONS: Readonly<Record<string, AttackPresentation>> = {
  // Z keeps the complete directional attack, sped up for a tighter hit.
  punch: {
    textureKey: 'punch-directions',
    animationKeyPrefix: 'punch',
    framesPerDirection: 8,
    animationFrameRate: 18,
    animationFrames: [0, 1, 2, 3, 4, 5, 6, 7],
    impactFrameIndices: [4],
    durationMs: 450,
    lockMovement: true,
    charge: {
      holdFrameIndex: 2,
      maxChargeMs: 3000,
      maxRangeBonus: 36,
      minimumKnockbackForce: 30,
      maximumKnockbackForce: 112,
      maximumKnockbackDistance: 112,
      postReleaseHoldFrameIndex: 4,
      postReleaseHoldMs: 200,
    },
    shockwave: {
      travelDistance: 48,
      durationMs: 360,
      startScale: 0.28,
      endScale: 0.76,
    },
    cameraShake: Z_PUNCH_SHAKE,
  },
  // The supplied 2-hit sheet is split at its strike frames so one click is one hit.
  'basic-punch-right': {
    textureKey: 'punch-combo-directions',
    stationaryTextureKey: 'punch-combo-stationary-directions',
    motionBlend: {
      overlayTextureKey: 'punch-combo-motion-upper',
      lowerBodyTextureKey: 'player-lower-body',
    },
    animationKeyPrefix: 'punch-right',
    framesPerDirection: 16,
    animationFrameRate: 28,
    animationFrames: [0, 1, 2, 3, 4, 5, 13, 14, 15],
    impactFrameIndices: [3],
    durationMs: 330,
    lockMovement: false,
    cameraShake: MOUSE_PUNCH_SHAKE,
  },
  'basic-punch-left': {
    textureKey: 'punch-combo-directions',
    stationaryTextureKey: 'punch-combo-stationary-directions',
    motionBlend: {
      overlayTextureKey: 'punch-combo-motion-upper',
      lowerBodyTextureKey: 'player-lower-body',
    },
    animationKeyPrefix: 'punch-left',
    framesPerDirection: 16,
    animationFrameRate: 28,
    animationFrames: [0, 1, 2, 4, 5, 6, 13, 14, 15],
    impactFrameIndices: [5],
    durationMs: 330,
    lockMovement: false,
    cameraShake: MOUSE_PUNCH_SHAKE,
  },
  'basic-punch-full-combo': {
    textureKey: 'punch-combo-directions',
    stationaryTextureKey: 'punch-combo-stationary-directions',
    motionBlend: {
      overlayTextureKey: 'punch-combo-motion-upper',
      lowerBodyTextureKey: 'player-lower-body',
    },
    animationKeyPrefix: 'punch-full-combo',
    framesPerDirection: 16,
    animationFrameRate: 30,
    animationFrames: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15],
    impactFrameIndices: [3, 6],
    durationMs: 540,
    lockMovement: false,
    cameraShake: MOUSE_PUNCH_SHAKE,
  },
};

export function getAttackAnimationKey(presentation: AttackPresentation, direction: PlayerDirection): string {
  return `${presentation.animationKeyPrefix ?? 'attack'}-${direction}`;
}

export function getStationaryAttackAnimationKey(presentation: AttackPresentation, direction: PlayerDirection): string {
  return `${presentation.animationKeyPrefix ?? 'attack'}-stationary-${direction}`;
}
