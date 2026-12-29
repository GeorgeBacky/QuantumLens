import {
  AdditiveBlending,
  BufferGeometry,
  Color,
  Float32BufferAttribute,
  Group,
  LineBasicMaterial,
  LineLoop,
  LineSegments,
  Mesh,
  OrthographicCamera,
  Points,
  PointsMaterial,
  Scene,
  WebGLRenderer,
} from "three";

export { mountLens } from "./lens";
export { mountShield } from "./shield";
export { mountWallet } from "./wallet-model";

import { medallion } from "./medallion";
import { orbits } from "./orbits";

const full = Math.PI * 2;
function track(side: number, t: number, phase: number) {
  // A twisted bundle with depth. Endpoints are locked to the two UI nodes.
  const envelope = Math.sin(Math.PI * t);
  const angle = phase + t * 4.6;
  return [
    side * t,
    envelope * (Math.sin(angle) * 0.66 + 0.21 * Math.sin(t * full + side)) +
      0.065 * Math.sin(phase),
    Math.cos(angle) * envelope * 0.63,
  ] as const;
}

function bridge(side: number, color: string, light: boolean) {
  const group = new Group();
  const lines: number[] = [];
  const dots: number[] = [];
  const bright: number[] = [];
  for (let strand = 0; strand < 40; strand++) {
    const phase = (strand * full) / 40;
    for (let i = 0; i < 64; i++) {
      const coords = track(side, i / 64, phase);
      lines.push(...coords, ...track(side, (i + 1) / 64, phase));
      const seed = Math.abs(Math.sin(i * 173.12 + strand * 91.81) * 8138.39) % 1;
      if (seed > 0.94) dots.push(...coords);
      if (seed < 0.007) bright.push(...coords);
      if (seed > 0.91)
        dots.push(side * (i / 64 + 0.24), coords[1] * 1.65 + Math.cos(strand) * 0.26, coords[2]);
    }
  }
  function geometry(values: number[]) {
    return new BufferGeometry().setAttribute("position", new Float32BufferAttribute(values, 3));
  }
  const opts = {
    color: new Color(color),
    transparent: true,
    depthWrite: false,
    ...(!light && { blending: AdditiveBlending }),
  };
  const strands = new LineSegments(
    geometry(lines),
    new LineBasicMaterial({ ...opts, opacity: light ? 0.16 : 0.19 }),
  );
  const dust = new Points(
    geometry(dots),
    new PointsMaterial({ ...opts, opacity: 0.48, size: 1.28, sizeAttenuation: false }),
  );
  const glints = new Points(
    geometry(bright),
    new PointsMaterial({ ...opts, opacity: 0.96, size: 2.5, sizeAttenuation: false }),
  );
  const tracer = new Points(
    geometry([0, 0, 0]),
    new PointsMaterial({ ...opts, size: 3.3, sizeAttenuation: false }),
  );
  group.add(strands, dust, glints, tracer);
  group.position.z = -100;
  return { group, tracer, side };
}

// Only presentation colors cross this boundary. No addresses, amounts or wallet state.
export function mountScene(
  canvas: HTMLCanvasElement,
  privateSource: boolean,
  privateDestination: boolean,
) {
  const context = canvas.getContext("webgl2", {
    alpha: true,
    antialias: true,
    powerPreference: "low-power",
  });
  if (!context) return;
  const renderer = new WebGLRenderer({ canvas, context, alpha: true, antialias: true });
  const scene = new Scene();
  const camera = new OrthographicCamera(-1, 1, 1, -1, 0.1, 1200);
  camera.position.z = 550;
  const time = { value: 0 };
  const ratio = { value: 1 };
  const coin = medallion(time);
  const orbit = orbits(time, ratio, true);
  scene.add(coin, orbit);
  const host = canvas.parentElement;
  if (!host) throw new Error("Missing scene");
  const style = getComputedStyle(host);
  const isLight = document.documentElement.dataset.theme === "light";
  orbit.visible = !isLight;
  const bridges = [
    bridge(-1, style.getPropertyValue(privateSource ? "--mint" : "--amber").trim(), isLight),
    bridge(1, style.getPropertyValue(privateDestination ? "--mint" : "--amber").trim(), isLight),
  ];
  for (const b of bridges) scene.add(b.group);
  const preference = matchMedia("(prefers-reduced-motion: reduce)");
  let frame = 0;
  let start = performance.now();
  let active = true;
  let hover = 0;
  let tilt = 0;
  let lost = false;
  function paint(now: number) {
    frame = 0;
    if (lost || !active || document.hidden) return;
    const progress = preference.matches ? 1 : Math.min(1, Math.max(0, now - start) / 2700);
    time.value = progress * 4;
    tilt += (hover - tilt) * 0.16;
    const ripple = Math.sin(progress * Math.PI);
    coin.rotation.set(
      0.16 + 0.09 * tilt,
      -0.45 + tilt * 0.34 - 0.32 * ripple,
      0.14 - 0.23 * ripple,
    );
    orbit.rotation.set(0, 0.1 * tilt, 0.34 + 0.06 * tilt + 0.13 * ripple, "ZXY");
    for (const { group, side, tracer } of bridges) {
      group.rotation.x = 0.22 * tilt + Math.sin(progress * full) * 0.36;
      const t = side === -1 ? 1 - progress * 2 : progress * 2 - 1;
      tracer.visible = t > 0 && t < 1;
      if (tracer.visible) tracer.position.set(...track(side, t, 0.7));
    }
    renderer.render(scene, camera);
    host?.setAttribute("data-renderer", "three");
    if (progress < 1 || Math.abs(hover - tilt) > 0.002) request();
  }
  function request() {
    if (!frame) frame = requestAnimationFrame(paint);
  }
  function resize() {
    const w = canvas.clientWidth,
      h = canvas.clientHeight;
    if (!w || !h) return;
    if (!active || document.hidden) host?.removeAttribute("data-renderer");
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.setSize(w, h, false);
    camera.left = -w / 2;
    camera.right = w / 2;
    camera.top = h / 2;
    camera.bottom = -h / 2;
    camera.updateProjectionMatrix();
    const radius = Math.min(0.348 * h, 0.112 * w);
    ratio.value = renderer.getPixelRatio() * Math.min(0.84, radius / 96);
    orbit.scale.setScalar(radius);
    host?.style.setProperty("--coin-radius", `${radius}px`);
    coin.scale.setScalar(radius);
    for (const { group } of bridges)
      group.scale.set(w * (w < 400 ? 0.33 : 0.34), radius * 0.85, radius * 0.7);
    request();
  }
  const resizeObserver = new ResizeObserver(resize);
  resizeObserver.observe(canvas);
  const visibility = new IntersectionObserver((entries) => {
    active = Boolean(entries[0]?.isIntersecting);
    if (active) request();
  });
  visibility.observe(canvas);
  const move = (event: PointerEvent) => {
    if (preference.matches || event.pointerType === "touch") return;
    const { x, width } = canvas.getBoundingClientRect();
    hover = ((event.clientX - x) / width) * 2 - 1;
    request();
  };
  const rest = () => {
    hover = 0;
    request();
  };
  const fallback = () => {
    lost = true;
    host.removeAttribute("data-renderer");
  };
  const restore = () => {
    lost = false;
    resize();
  };
  const replay = () => {
    start = performance.now();
    request();
  };
  const events = new AbortController();
  const options = { signal: events.signal };
  canvas.addEventListener("webglcontextlost", fallback, options);
  canvas.addEventListener("webglcontextrestored", restore, options);
  host.addEventListener("pointermove", move, options);
  host.addEventListener("pointerleave", rest, options);
  document.addEventListener("visibilitychange", request, options);
  preference.addEventListener("change", rest, options);
  resize();
  return {
    replay,
    dispose() {
      cancelAnimationFrame(frame);
      resizeObserver.disconnect();
      visibility.disconnect();
      events.abort();
      scene.traverse((object) => {
        if (
          object instanceof Mesh ||
          object instanceof LineSegments ||
          object instanceof LineLoop ||
          object instanceof Points
        ) {
          object.geometry.dispose();
          object.material.dispose();
        }
      });
      renderer.dispose();
      host.removeAttribute("data-renderer");
      host.style.removeProperty("--coin-radius");
    },
  };
}
