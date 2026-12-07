/**
 * Turning the tree so one photo faces the camera. Angles are round the trunk
 * (the y axis), measured the way Three.js turns a group: a point at angle a
 * ends up at a + spin once the tree has turned by `spin`.
 */

/** Angle round the trunk of a point hanging at (x, z). */
export function hangingAngle(x: number, z: number): number {
  return Math.atan2(x, z);
}

/** The spin, nearest to `current`, that brings a photo at `photoAngle` straight in front of a camera at `cameraAzimuth`. */
export function spinToFace(photoAngle: number, cameraAzimuth: number, current: number): number {
  const wanted = cameraAzimuth - photoAngle;
  // Into (-π, π]: the short way round, however often the tree has spun.
  const turn = wanted - current - 2 * Math.PI * Math.round((wanted - current) / (2 * Math.PI));
  return current + turn;
}

/** How far a camera with this vertical field of view (degrees) stands to fit `height` top to bottom. */
export function distanceToFit(height: number, fovDeg: number): number {
  return height / 2 / Math.tan((fovDeg * Math.PI) / 360);
}
