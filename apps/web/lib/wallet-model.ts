import {
  CircleGeometry,
  ExtrudeGeometry,
  Group,
  type Material,
  Mesh,
  ShaderMaterial,
  Shape,
  TorusGeometry,
} from "three";
import { mountHero } from "./hero-scene";
import { metalFinish } from "./medallion";
import { zcashMark } from "./zcash-mark";

// A folio, two staggered cards, a raised clasp and a debossed front panel.
function rounded(w: number, h: number, r: number) {
  const x = w / 2,
    y = h / 2;
  const s = new Shape();
  s.moveTo(-x + r, -y);
  s.lineTo(x - r, -y);
  s.quadraticCurveTo(x, -y, x, -y + r);
  s.lineTo(x, y - r);
  s.quadraticCurveTo(x, y, x - r, y);
  s.lineTo(-x + r, y);
  s.quadraticCurveTo(-x, y, -x, y - r);
  s.lineTo(-x, -y + r);
  s.quadraticCurveTo(-x, -y, -x + r, -y);
  return s;
}

function wallet(time: { value: number }) {
  const root = new Group();
  const body = new Group();
  body.rotation.set(-0.45, 0.08, 0.14);
  body.position.set(0.03, -0.12, 0);
  root.add(body);
  const rim = metalFinish(time, 3);
  const gold = metalFinish(time, 2);
  const leather = new ShaderMaterial({
    uniforms: { time },
    vertexShader: `varying vec3 p;varying vec3 n;
   void main(){p=position;n=normalMatrix*normal;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
    fragmentShader: `varying vec3 p;varying vec3 n;uniform float time;
   float random(vec2 a){vec3 v=fract(a.xyx*vec3(.1031,.103,.0973));v+=dot(v,v.yzx+33.33);return fract((v.x+v.y)*v.z);}
   void main(){
    vec3 normal=normalize(n);
    float grain=random(floor(p.xy*410.))*.075+random(floor(p.xy*153.))*.034;
    float rim=pow(1.-abs(normal.z),2.)*.19;
    float shine=.17*exp(-pow(abs(p.x+p.y*.55+.51+sin(time*.61)*.12),2.)*3.);
    vec3 face=vec3(.033,.033,.039)+vec3(.97,.94,.87)*(grain+rim+shine);
    gl_FragColor=vec4(face,1.);
   }`,
  });
  function part(
    shape: Shape,
    material: Material,
    x: number,
    y: number,
    z: number,
    depth: number,
    bevel: number,
    tilt = 0,
  ) {
    const mesh = new Mesh(
      new ExtrudeGeometry(shape, {
        depth,
        bevelSize: bevel,
        bevelThickness: bevel,
        bevelSegments: 5,
        curveSegments: 18,
      }),
      material,
    );
    mesh.position.set(x, y, z);
    mesh.rotation.z = tilt;
    body.add(mesh);
    return mesh;
  }
  function panel(
    w: number,
    h: number,
    r: number,
    mat: Material,
    x: number,
    y: number,
    z: number,
    d: number,
    b: number,
    a = 0,
  ) {
    return part(rounded(w, h, r), mat, x, y, z, d, b, a);
  }
  panel(2.16, 1.44, 0.17, leather, 0, 0, -0.31, 0.1, 0.047);
  panel(2.08, 1.36, 0.14, rim, 0, 0, -0.21, 0.04, 0.018);
  panel(1.86, 1.12, 0.1, rim, -0.04, 0.42, -0.125, 0.035, 0.017, 0.19);
  panel(1.76, 1.02, 0.08, leather, -0.04, 0.42, -0.08, 0.009, 0.009, 0.19);
  panel(1.91, 1.13, 0.1, gold, 0.04, 0.318, -0.031, 0.057, 0.015, 0.075);
  panel(1.9, 0.058, 0.018, leather, 0.012, 0.76, 0.036, 0.007, 0.004, 0.075);
  panel(2.14, 1.42, 0.16, rim, 0, 0, 0.068, 0.07, 0.043);
  panel(2.12, 1.4, 0.155, leather, 0, 0, 0.162, 0.04, 0.043);
  panel(2.06, 1.34, 0.145, rim, 0, 0, 0.241, 0.006, 0.008);
  panel(2.034, 1.314, 0.14, leather, 0, 0, 0.254, 0.009, 0.007);
  const mark = part(zcashMark(), gold, -0.26, 0, 0.268, 0.078, 0.017);
  mark.scale.set(0.73, 0.73, 0.68);
  panel(0.78, 0.51, 0.22, rim, 0.8, 0, 0.265, 0.059, 0.025);
  panel(0.74, 0.47, 0.21, leather, 0.8, 0, 0.337, 0.016, 0.02);
  const stud = new Mesh(new CircleGeometry(0.109, 64), rim);
  stud.position.set(0.7, 0, 0.38);
  body.add(stud);
  const snap = new Mesh(new TorusGeometry(0.113, 0.019, 12, 56), gold);
  snap.position.set(0.7, 0, 0.387);
  body.add(snap);
  return root;
}

export function mountWallet(canvas: HTMLCanvasElement, available: (ready: boolean) => void) {
  return mountHero(canvas, available, wallet);
}
