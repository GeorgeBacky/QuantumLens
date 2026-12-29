import {
  CircleGeometry,
  Group,
  LatheGeometry,
  Mesh,
  ShaderMaterial,
  TorusGeometry,
  Vector2,
} from "three";
import { mountHero } from "./hero-scene";
import { medallion, metalFinish } from "./medallion";

// Fixed geometry. The lens never receives an address or inspection data.
function lens(time: { value: number }) {
  const instrument = new Group();
  const head = medallion(time);
  instrument.add(head);
  head.position.set(-0.2, 0.21, 0);
  head.scale.setScalar(0.88);
  const gold = metalFinish(time, 3);
  const graphite = metalFinish(time, 4);
  const bezel = new Mesh(new TorusGeometry(0.974, 0.058, 24, 160), gold);
  bezel.position.z = 0.144;
  head.add(bezel);

  // Two softbox reflections on the domed cover. The rim catches the light as it tilts.
  const glass = new Mesh(
    new CircleGeometry(0.922, 160),
    new ShaderMaterial({
      transparent: true,
      depthWrite: false,
      vertexShader: `
      varying vec3 surface;
      varying vec2 p;
      void main(){
        p = position.xy;
        surface = normalMatrix * normal;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.);
      }`,
      fragmentShader: `
      varying vec3 surface;
      varying vec2 p;
      void main(){
        float r = length(p);
        float arc = p.y - p.x*.56 + r*r*.42 + surface.x*.48;
        float light = smoothstep(.60,.62,arc)*(1.-smoothstep(.64,1.3,arc));
        float rim = pow(r/.923,8.)*(.46+.36*sin(atan(p.y,p.x)*2.));
        gl_FragColor = vec4(.93,.975,1.,.026+light*.155+rim*.43);
      }`,
    }),
  );
  glass.position.z = 0.22;
  head.add(glass);

  const handle = new Group();
  handle.rotation.z = -2.29;
  head.add(handle);
  function turn(profile: [number, number][], material = gold) {
    const geometry = new LatheGeometry(
      profile.map(([r, y]) => new Vector2(r, y)),
      72,
    );
    handle.add(new Mesh(geometry, material));
  }
  turn([
    [0.09, 0.98],
    [0.09, 1.07],
    [0.13, 1.09],
    [0.13, 1.17],
    [0.165, 1.19],
    [0.165, 1.27],
    [0.14, 1.29],
  ]);
  turn(
    [
      [0.15, 1.26],
      [0.155, 1.31],
      [0.146, 1.45],
      [0.159, 1.95],
      [0.168, 2.02],
    ],
    graphite,
  );
  for (const y of [1.32, 1.37, 1.89, 1.94])
    turn([
      [0.15, y],
      [0.161, y + 0.005],
      [0.161, y + 0.02],
      [0.15, y + 0.025],
    ]);
  turn([
    [0.158, 1.99],
    [0.178, 2.01],
    [0.178, 2.09],
    [0.16, 2.12],
    [0.1, 2.145],
    [0, 2.15],
  ]);
  return instrument;
}

export function mountLens(canvas: HTMLCanvasElement, available: (ready: boolean) => void) {
  return mountHero(canvas, available, lens);
}
