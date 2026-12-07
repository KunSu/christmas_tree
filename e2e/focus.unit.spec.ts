import { expect, test } from '@playwright/test';
import { distanceToFit, hangingAngle, spinToFace } from '../src/tree/focus';

const facing = (x: number, z: number, spin: number, cameraAzimuth: number) => {
  // The tree turns round y by `spin`: where the photo ends up, as an angle round the trunk.
  const wx = x * Math.cos(spin) + z * Math.sin(spin);
  const wz = -x * Math.sin(spin) + z * Math.cos(spin);
  return Math.cos(Math.atan2(wx, wz) - cameraAzimuth);
};

test('the spin that turns a photo to the camera puts it straight in front', () => {
  for (const [x, z] of [[1, 0], [0, -2], [-1.5, 0.3], [0.2, 3]]) {
    for (const az of [0, 1, -2.5]) {
      const spin = spinToFace(hangingAngle(x, z), az, 0);
      expect(facing(x, z, spin, az)).toBeCloseTo(1, 6);
    }
  }
});

test('the tree takes the short way round, from wherever it has spun to', () => {
  // Already spun three times over: no unwinding.
  const current = 6 * Math.PI + 0.1;
  const spin = spinToFace(hangingAngle(1, 0), 0, current);
  expect(Math.abs(spin - current)).toBeLessThanOrEqual(Math.PI);
  expect(facing(1, 0, spin, 0)).toBeCloseTo(1, 6);
  // A photo just behind the front turns a little, not nearly all the way.
  expect(Math.abs(spinToFace(0.1, 0, 0) - -0.1)).toBeLessThan(1e-9);
});

test('the close-up distance fits a height into the camera\'s vertical view', () => {
  const d = distanceToFit(14, 50);
  expect(2 * d * Math.tan((25 * Math.PI) / 180)).toBeCloseTo(14, 6);
});
