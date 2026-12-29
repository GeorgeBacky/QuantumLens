import { ExtrudeGeometry, Group, Mesh, Path, Shape } from "three";
import { mountHero } from "./hero-scene";
import { metalFinish } from "./medallion";

// A crown and a rolled, double-bevelled edge around a recessed graphite face.
function crest() {
  const shape = new Shape();
  shape.moveTo(0, 1.04);
  shape.bezierCurveTo(0.12, 1.04, 0.39, 0.76, 0.83, 0.72);
  shape.quadraticCurveTo(0.9, 0.71, 0.9, 0.61);
  shape.lineTo(0.9, 0.19);
  shape.bezierCurveTo(0.9, -0.42, 0.55, -0.82, 0.08, -1.087);
  shape.quadraticCurveTo(0, -1.13, -0.08, -1.087);
  shape.bezierCurveTo(-0.55, -0.82, -0.9, -0.42, -0.9, 0.19);
  shape.lineTo(-0.9, 0.61);
  shape.quadraticCurveTo(-0.9, 0.71, -0.83, 0.72);
  shape.bezierCurveTo(-0.39, 0.76, -0.12, 1.04, 0, 1.04);
  return shape;
}

function shield(time: { value: number }) {
  const group = new Group();
  const gold = metalFinish(time, 3);
  const graphite = metalFinish(time, 1);
  function plate(
    shape: Shape,
    scale: number,
    z: number,
    depth: number,
    bevel: number,
    finish = gold,
  ) {
    const part = new Mesh(
      new ExtrudeGeometry(shape, {
        depth,
        bevelSize: bevel,
        bevelThickness: bevel,
        bevelSegments: 6,
        curveSegments: 48,
      }),
      finish,
    );
    part.scale.set(scale, scale, 1);
    part.position.z = z;
    group.add(part);
  }
  const face = crest();
  plate(face, 1, -0.16, 0.22, 0.043);
  plate(face, 0.982, 0.065, 0.016, 0.018, graphite);
  plate(face, 0.948, 0.095, 0.03, 0.021);
  plate(face, 0.897, 0.127, 0.014, 0.013, graphite);
  plate(face, 0.835, 0.142, 0.006, 0.006);
  plate(face, 0.822, 0.149, 0.006, 0.007, graphite);

  const hoop = new Shape();
  hoop.moveTo(-0.279, 0.02);
  hoop.lineTo(-0.279, 0.263);
  hoop.absarc(0, 0.263, 0.279, Math.PI, 0, true);
  hoop.lineTo(0.279, 0.02);
  hoop.lineTo(0.211, 0.02);
  hoop.lineTo(0.211, 0.263);
  hoop.absarc(0, 0.263, 0.211, 0, Math.PI, false);
  hoop.lineTo(-0.211, 0.02);
  hoop.closePath();
  plate(hoop, 1, 0.169, 0.054, 0.021);

  const lock = new Shape();
  lock.moveTo(-0.296, 0.116);
  lock.lineTo(0.296, 0.116);
  lock.quadraticCurveTo(0.381, 0.116, 0.381, 0.031);
  lock.lineTo(0.381, -0.305);
  lock.quadraticCurveTo(0.381, -0.39, 0.296, -0.39);
  lock.lineTo(-0.296, -0.39);
  lock.quadraticCurveTo(-0.381, -0.39, -0.381, -0.305);
  lock.lineTo(-0.381, 0.031);
  lock.quadraticCurveTo(-0.381, 0.116, -0.296, 0.116);
  const hole = new Path();
  hole.absarc(0, -0.076, 0.098, -1.02, Math.PI + 1.02, false);
  hole.lineTo(-0.067, -0.27);
  hole.lineTo(0.067, -0.27);
  hole.closePath();
  lock.holes.push(hole);
  plate(lock, 1, 0.177, 0.09, 0.019, metalFinish(time, 2));
  return group;
}

export function mountShield(canvas: HTMLCanvasElement, available: (ready: boolean) => void) {
  return mountHero(canvas, available, shield);
}
