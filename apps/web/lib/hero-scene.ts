import {
  LineLoop,
  LineSegments,
  Mesh,
  OrthographicCamera,
  Points,
  Scene,
  WebGLRenderer,
} from "three";
import { medallion } from "./medallion";
import { orbits } from "./orbits";

export function mountHero(
  canvas: HTMLCanvasElement,
  available: (ready: boolean) => void,
  model = medallion,
) {
  const context = canvas.getContext("webgl2", {
    alpha: true,
    antialias: true,
    powerPreference: "low-power",
  });
  if (!context) return;
  const renderer = new WebGLRenderer({ canvas, context, alpha: true, antialias: true });
  const scene = new Scene();
  const camera = new OrthographicCamera(-2.48, 2.48, 1.67, -1.67, 0.1, 20);
  camera.position.z = 8;
  const time = { value: 0 },
    ratio = { value: 1 };
  const coin = model(time);
  const orbit = orbits(time, ratio);
  scene.add(coin, orbit);
  let frame = 0,
    last = 0;
  let visible = true,
    lost = false,
    paused = false,
    ready = false;
  let aimX = 0,
    aimY = 0,
    x = 0,
    y = 0;
  const abort = new AbortController();
  const opts = { signal: abort.signal };

  function draw(now: number) {
    frame = 0;
    if (document.hidden || !visible || lost) return;
    if (!paused) {
      request();
      if (last && now - last < 1000 / 32) return;
      const dt = last ? Math.min((now - last) / 1000, 0.09) : 0;
      time.value += dt;
      last = now;
      const smooth = 1 - Math.exp(-dt * 5);
      x += (aimX - x) * smooth;
      y += (aimY - y) * smooth;
    }
    const t = time.value;
    coin.rotation.set(
      0.18 + Math.sin(0.73 * t) * 0.045 + y * 0.25,
      -0.51 + Math.sin(0.56 * t) * 0.083 + x * 0.35,
      (model === medallion ? 0.18 : -0.084) + Math.sin(0.45 * t) * 0.035,
    );
    coin.position.y = 0.044 + Math.sin(t * 0.86) * 0.049;
    orbit.rotation.set(0.018 * y, 0.073 * x, 0.394 + 0.013 * Math.sin(t * 0.47) + 0.046 * x, "ZXY");
    renderer.render(scene, camera);
    if (!ready) {
      ready = true;
      available(true);
    }
  }
  function request() {
    if (!frame) frame = requestAnimationFrame(draw);
  }
  function resize() {
    const width = canvas.clientWidth;
    if (!width) return;
    const density = Math.min(window.devicePixelRatio, 1.85, 1660 / width);
    renderer.setPixelRatio(density);
    renderer.setSize(width, canvas.clientHeight, false);
    ratio.value = density * Math.min(1.34, Math.max(0.66, width / 960));
    last = 0;
    request();
  }
  const size = new ResizeObserver(resize);
  size.observe(canvas);
  const visibility = new IntersectionObserver(([entry]) => {
    visible = Boolean(entry?.isIntersecting);
    if (visible) request();
  });
  visibility.observe(canvas);
  canvas.addEventListener(
    "pointermove",
    (event) => {
      if (paused || event.pointerType === "touch") return;
      const rect = canvas.getBoundingClientRect();
      aimX = ((event.clientX - rect.x) / rect.width) * 2 - 1;
      aimY = ((event.clientY - rect.y) / rect.height) * 2 - 1;
    },
    opts,
  );
  canvas.addEventListener(
    "pointerleave",
    () => {
      aimX = aimY = 0;
    },
    opts,
  );
  canvas.addEventListener(
    "webglcontextlost",
    () => {
      lost = true;
      ready = false;
      available(false);
    },
    opts,
  );
  canvas.addEventListener(
    "webglcontextrestored",
    () => {
      lost = false;
      resize();
    },
    opts,
  );
  document.addEventListener("visibilitychange", request, opts);
  resize();
  return {
    pause(value: boolean) {
      paused = value;
      last = 0;
      request();
    },
    dispose() {
      abort.abort();
      cancelAnimationFrame(frame);
      size.disconnect();
      visibility.disconnect();
      scene.traverse((item) => {
        if (
          item instanceof Mesh ||
          item instanceof Points ||
          item instanceof LineLoop ||
          item instanceof LineSegments
        ) {
          item.geometry.dispose();
          item.material.dispose();
        }
      });
      renderer.dispose();
    },
  };
}
