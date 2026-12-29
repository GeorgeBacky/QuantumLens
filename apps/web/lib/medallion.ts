import {
  CircleGeometry,
  ExtrudeGeometry,
  Group,
  LatheGeometry,
  Mesh,
  ShaderMaterial,
  TorusGeometry,
  Vector2,
} from "three";
import { zcashMark } from "./zcash-mark";

// A brushed finish in local coordinates keeps the grain fixed to the metal.
// The softbox reflections move with the normal as the viewer tilts the coin.
const metal = `
varying vec3 localPosition;
varying vec3 surface;
uniform float time;
uniform float part;

float band(float x, float width) {
  return exp(-x*x/(width*width));
}
float grain(vec2 xy) {
  vec3 p = fract(vec3(xy.xyx) * vec3(.1031,.1030,.0973));
  p += dot(p,p.yzx+33.33);
  return fract((p.x+p.y)*p.z) - .5;
}
vec3 gold(float f) {
  vec3 color=mix(vec3(.12,.063,.021),vec3(.94,.59,.133),smoothstep(.0,.73,f));
  color=mix(color,vec3(1.,.839,.432),smoothstep(.63,.98,f));
  return mix(color,vec3(1.,.987,.85),smoothstep(.93,1.3,f));
}
void main() {
  vec2 p=localPosition.xy;
  vec3 n=normalize(surface);
  float angle=atan(p.y,p.x);
  float r=length(p);
  float shift=.11*sin(.63*time)+.55*n.x+.23;
  float noise=grain(floor(p*620.));
  float brush=grain(floor(p*vec2(23.,960.)));
  float key=dot(n,normalize(vec3(-.55,.7,.5)));
  float spec=.25+.36*max(key,0.)+.21*n.z;
  spec+=.65*band(n.x+n.y*.6-.61,.19)+.6*band(n.x+n.y-.04,.16);
  spec-=.33*band(n.x-.29,.12)+.28*band(n.y+.7,.11);
  vec3 color;
  if (part<.5) {
    // Milled rim. Cut the grooves only into the cylindrical edge.
    float flutes=sin(angle*168.);
    float edge=1.-smoothstep(.076,.085,abs(localPosition.z));
    float light=sin(angle*3.+1.9+shift)*.21+sin(angle*7.+.3)*.10;
    spec+=light+.32*band(p.x+p.y-.15,.32);
    spec=mix(spec, (.44+light*1.65+.46*band(p.y+.35,.2))*
        (.37+.75*smoothstep(-.8,.4,flutes))+.4*band(flutes-.84,.18),edge);
    spec+=.15*sin(r*820.)*(1.-edge);
    color=gold(spec)+noise*.08;
  } else if (part<1.5) {
    // Recessed graphite dial, lathe lines, fine engraved ticks and a raised lip.
    float light=band(p.x+p.y*.63+shift+.33,.7)*.15+.12*band(p.x+p.y+.53,.20);
    light+=.04*pow(abs(sin(angle*3.+.3)),2.);
    float lines=sin(r*514.+.43*sin(angle*44.));
    color=vec3(.063,.061,.055)+vec3(1.,.98,.97)*light+lines*.018+noise*.082;
    color*=1.-.7*smoothstep(.83,.942,r);
    if(r>.786 && r<.909){
      float a=angle*144.;
      float tick=smoothstep(.2,.8,cos(a));
      float size=mix(.022,.055,smoothstep(.92,.99,cos(angle*24.)));
      float cuts=tick*smoothstep(.889-size-.004,.889-size,r)*(1.-smoothstep(.887,.89,r));
      color+=gold(.72+.28*sin(angle*3.+shift))*cuts*.91;
    }
  } else if (part<2.5) {
    float x=p.x+p.y*.57+shift;
    float stripe=.912-.13*p.y+.19*band(x+.3,.17)-.28*band(x-.19,.28);
    stripe+=.18*band(x-.53,.18)+.195*band(p.y-.38,.14);
    float face=smoothstep(.071,.077,localPosition.z);
    color=gold(mix(spec*.76,stripe,face)+.034*brush)+.052*noise;
    color+=band(localPosition.z-.073,.005)*vec3(.28,.225,.133);
  } else if (part<3.5) {
    color=gold(spec+.18*sin(4.*angle+shift)+.065*noise);
  } else {
    // Fine knurling and long highlights on the graphite handle.
    float around=atan(localPosition.z,p.x);
    float cut=.5+.5*cos(around*58.)*cos(p.y*370.);
    float roll=dot(n,normalize(vec3(-.72,.68,.26)));
    float shine=.27*band(roll-.47,.19)+.13*band(roll+.56,.12);
    color=vec3(.09,.087,.08)+vec3(1.,.945,.84)*shine+.051*cut+noise*.034;
  }
  gl_FragColor=vec4(color,1.);
}`;

export function metalFinish(time: { value: number }, part: number) {
  return new ShaderMaterial({
    uniforms: { part: { value: part }, time },
    vertexShader: `
        varying vec3 localPosition;
        varying vec3 surface;
        void main(){
          localPosition=position;
          surface=normalMatrix*normal;
          gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
        }`,
    fragmentShader: metal,
  });
}

export function medallion(time: { value: number }) {
  const group = new Group();
  const material = (part: number) => metalFinish(time, part);
  const profile = [
    new Vector2(0.92, -0.118),
    new Vector2(0.986, -0.118),
    new Vector2(1, -0.101),
    new Vector2(0.994, -0.085),
    new Vector2(0.994, 0.085),
    new Vector2(1, 0.101),
    new Vector2(0.997, 0.114),
    new Vector2(0.983, 0.129),
    new Vector2(0.934, 0.129),
    new Vector2(0.915, 0.116),
    new Vector2(0.915, 0.085),
  ];
  const rim = new LatheGeometry(profile, 240).rotateX(Math.PI / 2);
  const dial = new Mesh(new CircleGeometry(0.928, 192), material(1));
  dial.position.z = 0.103;
  group.add(new Mesh(rim, material(0)), dial);
  const trim = material(3);
  for (const [radius, thickness, height] of [
    [0.99, 0.009, 0.118],
    [0.915, 0.007, 0.117],
    [0.902, 0.0028, 0.106],
    [0.805, 0.003, 0.106],
    [0.776, 0.013, 0.112],
    [0.751, 0.002, 0.107],
  ] as const) {
    const ring = new Mesh(new TorusGeometry(radius, thickness, 8, 192), trim);
    ring.position.z = height;
    group.add(ring);
  }
  const glyph = zcashMark();
  const relief = new ExtrudeGeometry(glyph, {
    depth: 0.059,
    bevelSegments: 4,
    bevelSize: 0.014,
    bevelThickness: 0.018,
  });
  const letter = new Mesh(relief, material(2));
  letter.position.z = 0.123;
  group.add(letter);
  return group;
}
