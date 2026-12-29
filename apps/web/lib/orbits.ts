import {
  AdditiveBlending,
  BufferGeometry,
  Float32BufferAttribute,
  Group,
  LineLoop,
  Points,
  ShaderMaterial,
} from "three";

const full = Math.PI * 2;

// The same ellipse drives the illuminated filaments, grains and travelling nodes.
// Their actual depths let the near arc sweep across the lower edge of the coin.
const vertex = `
uniform float time;
uniform float ratio;
attribute vec3 style;
varying float energy;
varying float kind;
void main(){
  float phase=position.x+time*style.x;
  float radius=position.y;
  float offset=position.z;
  float x=cos(phase)*radius;
  float y=sin(phase)*(.393*radius+offset);
  vec3 pos=vec3(x,y,-sin(phase)*radius*.84);
  energy=style.z*(.85+.15*sin(phase*7.+time*.9));
  kind=style.y;
  if(kind<0.){
    pos=position;
    energy*=.75+.25*cos(time*1.1+position.x*21.);
  }
  gl_Position=projectionMatrix*modelViewMatrix*vec4(pos,1.);
  gl_PointSize=ratio*abs(kind);
}`;

const fragment = `
varying float energy;
varying float kind;
void main() {
  vec3 gold=vec3(1.,.61,.17);
  float opacity=energy;
  #ifndef FILAMENT
    vec2 p=gl_PointCoord*2.-1.;
    float d=length(p);
    if(abs(kind)>12.){
      float flare=exp(-d*5.)+.72*exp(-abs(p.y)*100.-abs(p.x)*4.);
      opacity*=flare+1.65*(1.-smoothstep(.032,.119,d));
      gold=mix(gold,vec3(1.,.96,.79),1.-smoothstep(.064,.135,d));
    }else{
      opacity*=(1.-smoothstep(.16,1.,d));
      gold=mix(gold,vec3(1.,.93,.7),.55*energy);
    }
  #endif
  gl_FragColor=vec4(gold,opacity);
}`;

export function orbits(time: { value: number }, ratio: { value: number }, compact = false) {
  let seed = 2177;
  const random = () => {
    seed = Math.imul(48271, seed) >>> 0;
    return seed / 4294967296;
  };
  const spread = () => random() + random() + random() - 1.5;
  const group = new Group();
  const data: number[] = [];
  const styles: number[] = [];
  function geometry(positions: number[], values: number[]) {
    return new BufferGeometry()
      .setAttribute("position", new Float32BufferAttribute(positions, 3))
      .setAttribute("style", new Float32BufferAttribute(values, 3));
  }
  function shader(line = false) {
    return new ShaderMaterial({
      uniforms: { time, ratio },
      transparent: true,
      depthWrite: false,
      blending: AdditiveBlending,
      vertexShader: vertex,
      fragmentShader: fragment,
      defines: line ? { FILAMENT: 1 } : {},
    });
  }
  const filaments = shader(true);
  for (const [r, offset, power] of [
    [1.63, 0.042, 0.3],
    [1.84, 0.06, 0.86],
    [1.88, 0.085, 0.23],
    [2.12, 0.14, 0.27],
    [2.36, 0.31, 0.16],
  ] as const) {
    const points: number[] = [],
      weights: number[] = [];
    for (let i = 0; i < 384; i++) {
      points.push((i / 384) * full, r, offset);
      weights.push(0, 1.0, power);
    }
    const wire = new LineLoop(geometry(points, weights), filaments);
    wire.frustumCulled = false;
    group.add(wire);
  }
  for (let i = 0; i < (compact ? 5300 : 16000); i++) {
    const a = full * random();
    const distance =
      i < (compact ? 2100 : 7200) ? 0.032 : i < (compact ? 3900 : 12000) ? 0.14 : 0.43;
    const r = 1.84 + distance * spread();
    data.push(a, r, 0.06 + distance * (spread() * 0.47 + 0.4 * Math.sin(a * 2.7)));
    styles.push(0.045 + random() * 0.095, 0.82 + random() ** 3 * 1.94, 0.21 + random() ** 3 * 0.76);
  }
  for (let i = 0; i < (compact ? 620 : 1900); i++) {
    data.push(spread() * 3.28, spread() * 2.46, random() * 2 - 2.6);
    styles.push(0, -(0.88 + random() ** 5 * 2.9), 0.1 + random() ** 3 * 0.85);
  }
  for (const [phase, radius, offset, speed, size] of [
    [-0.3, 1.84, 0.06, 0.136, 67],
    [2.75, 1.63, 0.042, 0.08, 43],
    [4.08, 1.84, 0.06, 0.136, 58],
    [0.87, 2.12, 0.14, 0.106, 39],
    [-1.01, 2.36, 0.31, 0.066, 42],
    [3.56, 2.12, 0.14, 0.106, 34],
  ] as const) {
    data.push(phase, radius, offset);
    styles.push(speed, size, 1);
  }
  const dust = new Points(geometry(data, styles), shader());
  dust.frustumCulled = false;
  group.add(dust);
  return group;
}
