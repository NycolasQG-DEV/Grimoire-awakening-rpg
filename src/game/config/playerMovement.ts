/** Central tuning for walking, sprinting, dashing, and their animation cadence. */
export const PLAYER_MOVEMENT_CONFIG = {
  speed: {
    walk: 115,
    sprint: 185,
    dash: 540,
  },
  dashDurationSeconds: 0.15,
  footsteps: {
    walkSpacing: 17,
    sprintSpacing: 22,
  },
  animationFrameMs: {
    walk: 140,
    sprint: 95,
  },
} as const;
