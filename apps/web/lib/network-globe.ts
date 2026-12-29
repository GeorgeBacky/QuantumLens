import {
  AdditiveBlending,
  BufferGeometry,
  Float32BufferAttribute,
  Group,
  IcosahedronGeometry,
  LineSegments,
  Mesh,
  Points,
  ShaderMaterial,
  SphereGeometry,
  Vector3,
  WireframeGeometry,
} from "three";
import { mountHero } from "./hero-scene";

// A decorative geodesic mesh. It does not depict node locations or payments.
function globe(time: { value: number }) {
  const group = new Group();
  const material = (fragmentShader: string, vertexShader: string) =>
    new ShaderMaterial({
      uniforms: { time },
      transparent: true,
      blending: AdditiveBlending,
      depthWrite: false,
      vertexShader,
      fragmentShader,
    });
  const vertex = `
 uniform float time;
 varying vec3 world;
 varying float light;
 void main(){
   float a=time*.067;
   vec3 p=position;
   p.xz=mat2(cos(a),-sin(a),sin(a),cos(a))*p.xz;
   vec4 v=modelViewMatrix*vec4(p,1.);
   world=position;
   light=clamp(.45+.53*(v.z+8.)+.16*v.y-.07*v.x,.06,1.);
   gl_Position=projectionMatrix*v;
 }`;
  const shape = new IcosahedronGeometry(1.014, 5);
  const wire = new WireframeGeometry(shape);
  shape.dispose();
  const edges = new LineSegments(
    wire,
    material(
      `
 uniform float time;
 varying vec3 world;
 varying float light;
 void main(){
   float ray=pow(max(0.,cos(world.x*3.4+world.z*4.3+world.y*2.-time*1.35)),14.);
   gl_FragColor=vec4(1.,.61,.135,light*(.28+ray*.64));
 }`,
      vertex,
    ),
  );
  group.add(edges);
  const unique = new Map<string, Vector3>();
  const pos = wire.getAttribute("position");
  for (let i = 0; i < pos.count; i++) {
    const p = new Vector3().fromBufferAttribute(pos, i);
    unique.set(
      p
        .toArray()
        .map((n) => n.toFixed(5))
        .join(),
      p,
    );
  }
  const points = new BufferGeometry().setFromPoints([...unique.values()]);
  points.setAttribute(
    "power",
    new Float32BufferAttribute(
      [...unique.keys()].map((_, i) => (i % 17 === 0 ? 1 : i % 5 === 0 ? 0.52 : 0.22)),
      1,
    ),
  );
  group.add(
    new Points(
      points,
      material(
        `
 varying float light;
 varying float hot;
 void main(){
  float d=distance(gl_PointCoord,vec2(.5))*2.;
  float core=1.-smoothstep(.07,.18,d);
  float glow=pow(max(1.-d,0.),4.)*.88;
  gl_FragColor=vec4(mix(vec3(1.,.53,.08),vec3(1.,.96,.68),core),light*(core*1.3+glow*hot));
 }`,
        `attribute float power; varying float hot; ` +
          vertex.replace(
            "world=position;",
            `
 world=position;
 hot=power*(.85+.15*sin(position.y*9.+time*2.));
 gl_PointSize=clamp((5.+hot*33.) * (.68+(v.z+8.)*.36), 2.,44.);
 `,
          ),
      ),
    ),
  );
  const globeCore = new Mesh(
    new SphereGeometry(1, 80, 54),
    new ShaderMaterial({
      vertexShader: `varying vec3 n;void main(){n=normalMatrix*normal; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
      fragmentShader: `varying vec3 n;
 void main(){
 float rim=pow(1.-max(normalize(n).z,0.),2.3);
 float beam=pow(max(dot(normalize(n),normalize(vec3(-.6,.7,.25))),0.),4.);
 gl_FragColor=vec4(vec3(.051,.042,.034)+vec3(1.,.59,.13)*(rim*(.7+.3*n.y)+.118*beam),1.);
 }`,
    }),
  );
  group.add(globeCore);
  return group;
}
export function mountNetwork(canvas: HTMLCanvasElement, available: (ready: boolean) => void) {
  return mountHero(canvas, available, globe);
}
