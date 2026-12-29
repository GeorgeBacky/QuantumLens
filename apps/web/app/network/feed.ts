import { useCallback, useEffect, useRef, useState } from "react";
import { maxAge, readSnapshot, type Snapshot } from "@/lib/network";

export function useNetworkFeed() {
  const [snapshot, show] = useState<Snapshot>();
  const [paused, setPaused] = useState(false);
  const [failed, setFailed] = useState(false);
  const [loading, setLoading] = useState(true);
  const [now, tick] = useState(0);
  const request = useRef<AbortController | null>(null);
  const previous = useRef<Snapshot | null>(null);
  const cancel = useCallback(() => {
    request.current?.abort();
    request.current = null;
    setLoading(false);
  }, []);
  const refresh = useCallback(async () => {
    if (document.hidden || request.current) return;
    const controller = new AbortController();
    request.current = controller;
    const timer = setTimeout(() => controller.abort(), 10000);
    setLoading(true);
    try {
      const response = await fetch("/network/summary.json", {
        mode: "same-origin",
        credentials: "omit",
        referrerPolicy: "no-referrer",
        cache: "no-store",
        redirect: "error",
        signal: controller.signal,
      });
      const type = response.headers.get("content-type")?.split(";")[0]?.trim();
      if (!response.ok || (type !== "application/json" && type !== "text/plain")) throw new Error();
      const next = readSnapshot(await response.json());
      if (controller.signal.aborted || request.current !== controller) return;
      if (previous.current && next.observedAt < previous.current.observedAt) throw new Error();
      previous.current = next;
      show(next);
      setFailed(false);
    } catch {
      if (request.current === controller) setFailed(true);
    } finally {
      clearTimeout(timer);
      if (request.current === controller) {
        request.current = null;
        setLoading(false);
        tick(Date.now());
      }
    }
  }, []);
  useEffect(() => {
    let poll: number | undefined;
    let age: number | undefined;
    function stop() {
      window.clearInterval(poll);
      window.clearInterval(age);
      cancel();
    }
    function check() {
      stop();
      if (document.hidden) return;
      tick(Date.now());
      if (paused) return;
      void refresh();
      poll = window.setInterval(refresh, 60000);
      age = window.setInterval(() => tick(Date.now()), 10000);
    }
    check();
    document.addEventListener("visibilitychange", check);
    window.addEventListener("pagehide", stop);
    function restore(event: PageTransitionEvent) {
      if (event.persisted) check();
    }
    window.addEventListener("pageshow", restore);
    return () => {
      stop();
      document.removeEventListener("visibilitychange", check);
      window.removeEventListener("pagehide", stop);
      window.removeEventListener("pageshow", restore);
    };
  }, [cancel, paused, refresh]);
  const stale = !!snapshot && (snapshot.delayed || failed || now - snapshot.observedAt > maxAge);
  const status = paused
    ? "Paused"
    : snapshot
      ? stale
        ? "Delayed"
        : "Live"
      : failed
        ? "Unavailable"
        : "Loading";
  const tip =
    status === "Live" && snapshot?.tip && now - snapshot.tip.observedAt <= maxAge
      ? snapshot.tip
      : null;
  return {
    snapshot,
    tip,
    status,
    loading,
    paused,
    failed,
    refresh,
    toggle: () => setPaused(!paused),
  };
}
