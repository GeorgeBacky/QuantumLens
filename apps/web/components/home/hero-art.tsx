"use client";

import { Pause, Play } from "lucide-react";
import type { ReactNode } from "react";
import { useEffect, useRef, useState } from "react";
import type { mountHero } from "@/lib/hero-scene";
import { mountLens, mountShield, mountWallet } from "@/lib/scene";

export function HeroArt({
  children,
  model = "coin",
}: {
  children: ReactNode;
  model?: "coin" | "shield" | "lens" | "network" | "wallet" | typeof mountHero;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const controller = useRef<ReturnType<typeof mountHero>>(undefined);
  const [ready, setReady] = useState(false);
  const [paused, setPaused] = useState(false);

  useEffect(() => {
    const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
    let active = true;
    function update() {
      setPaused(motion.matches);
      controller.current?.pause(motion.matches);
    }
    update();
    motion.addEventListener("change", update);
    const renderer =
      typeof model === "function"
        ? Promise.resolve(model)
        : model === "network"
          ? import("@/lib/network-globe").then((m) => m.mountNetwork)
          : model === "coin"
            ? import("@/lib/hero-scene").then((m) => m.mountHero)
            : Promise.resolve(
                model === "wallet" ? mountWallet : model === "lens" ? mountLens : mountShield,
              );
    void renderer
      .then((mountHero) => {
        if (!canvas.current || !active) return;
        controller.current = mountHero(canvas.current, setReady);
        update();
      })
      .catch(() => setReady(false));
    return () => {
      active = false;
      motion.removeEventListener("change", update);
      controller.current?.dispose();
      controller.current = undefined;
    };
  }, [model]);
  const label = paused ? "Play animation" : "Pause animation";
  return (
    <div className="hero-art" data-ready={ready}>
      <div className="coin-stage" aria-hidden="true">
        {children}
        <canvas ref={canvas} />
      </div>
      {ready && (
        <button
          type="button"
          className="pause-coin"
          aria-label={label}
          title={label}
          onClick={() => {
            controller.current?.pause(!paused);
            setPaused(!paused);
          }}
        >
          {paused ? <Play size={15} /> : <Pause size={15} />}
        </button>
      )}
    </div>
  );
}
