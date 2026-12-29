import { Group, Mesh, TorusGeometry } from "three";
import { mountHero } from "@/lib/hero-scene";
import { medallion, metalFinish } from "@/lib/medallion";
import { HeroArt } from "./home/hero-art";

function transfer(time: { value: number }) {
  const model = new Group();
  const coin = medallion(time);
  coin.scale.setScalar(0.78);
  coin.rotation.z = 0.26;
  model.add(coin);

  // Align two parallel gates with the orbit, compensating for the hero's initial tilt.
  const axis = new Group();
  axis.rotation.set(-0.18, 0.51, 0.084 + 0.37, "ZYX");
  model.add(axis);
  const gold = metalFinish(time, 3);
  for (const side of [-1, 1]) {
    const gate = new Group();
    gate.position.x = side * 1.18;
    gate.rotation.y = 1.2;
    axis.add(gate);
    for (const [radius, width] of [
      [0.694, 0.006],
      [0.756, 0.022],
      [0.795, 0.008],
    ] as const) {
      gate.add(new Mesh(new TorusGeometry(radius, width, 10, 168), gold));
    }
  }
  return model;
}

function mountMigration(canvas: HTMLCanvasElement, available: (ready: boolean) => void) {
  return mountHero(canvas, available, transfer);
}

export function MigrationArt() {
  return (
    <HeroArt model={mountMigration}>
      <svg
        viewBox="-248 -167 496 334"
        fill="none"
        stroke="currentColor"
        className="shield-still"
        aria-hidden="true"
      >
        <g transform="rotate(-21)">
          {[164, 184, 191, 212].map((r) => (
            <ellipse key={r} rx={r} ry={r * 0.41} opacity={r === 184 ? 0.75 : 0.32} />
          ))}
          {[-118, 118].map((x) => (
            <g key={x} transform={`translate(${x})`}>
              <ellipse rx="25" ry="69" />
              <ellipse rx="28" ry="75" strokeWidth="3" />
              <ellipse rx="30" ry="80" />
            </g>
          ))}
        </g>
        <g transform="rotate(-8) scale(.91 1)">
          <circle r="77" cx="7" strokeWidth="4" fill="var(--panel)" />
          <circle r="77" strokeWidth="4" fill="var(--panel)" />
          <circle r="68" strokeDasharray="1 3" strokeWidth="5" />
          <circle r="60" strokeWidth="2" />
          <path d="M0 -47V-29M0 29V47M-32 -29H23L-23 29H32" strokeWidth="15" />
        </g>
      </svg>
    </HeroArt>
  );
}
