// Player feel tuning (single source of truth; referenced by tests).
export const PLAYER_TUNING = {
  maxSpeed: 7.0, accelTime: 0.08, decelTime: 0.06, turnRate: 26, // rad/s while running
  buffer: 0.15, bufferWindows: { dash: 0.2, attack: 0.2, heavy: 0.2, special: 0.2, ranged: 0.15, reload: 0.25, interact: 0.15, heal: 0.15, swap: 0.15 }, aimFacingHold: 0.5,
  dash: { duration: 0.22, distance: 5.5, iStart: 0.04, iEnd: 0.18, charges: 2, recharge: 0.35, attackCancelFrom: 0.7, profile: 1.6 },
  hurtInvuln: 0.5, hurtStun: 0.26, staggerStun: 0.55, hurtDashCancel: 0.12,
  flask: { charges: 3, heal: 40, duration: 0.8, applyAt: 0.42, moveMul: 0.35 },
  comboLingerFrames: 8, footstepStride: 1.15,
  hp: 100, maxPoise: 30, radius: 0.4,
};
