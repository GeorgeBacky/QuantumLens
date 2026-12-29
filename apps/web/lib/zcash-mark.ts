import { Shape } from "three";

export function zcashMark() {
  const zed = new Shape();
  const outline = [
    [-0.09, 0.62],
    [0.09, 0.62],
    [0.09, 0.47],
    [0.42, 0.47],
    [0.42, 0.29],
    [-0.125, -0.265],
    [0.42, -0.265],
    [0.42, -0.47],
    [0.09, -0.47],
    [0.09, -0.62],
    [-0.09, -0.62],
    [-0.09, -0.47],
    [-0.42, -0.47],
    [-0.42, -0.29],
    [0.125, 0.265],
    [-0.42, 0.265],
    [-0.42, 0.47],
    [-0.09, 0.47],
  ] as const;
  zed.moveTo(-0.09, 0.47);
  for (const [x, y] of outline) zed.lineTo(x, y);
  return zed;
}
