"use client";

import { Menu as Bars, X } from "lucide-react";
import { type ReactNode, useEffect, useRef, useState } from "react";

export function Menu({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const nav = useRef<HTMLElement>(null);
  useEffect(() => {
    if (!open) return;
    function dismiss(event: Event) {
      if (event.target instanceof Node && !nav.current?.contains(event.target)) setOpen(false);
    }
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setOpen(false);
        trigger.current?.focus();
      }
    }
    const close = () => setOpen(false);
    const links = nav.current?.querySelector("#home-links");
    links?.addEventListener("click", close);
    document.addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", dismiss);
    document.addEventListener("focusin", dismiss);
    return () => {
      links?.removeEventListener("click", close);
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("pointerdown", dismiss);
      document.removeEventListener("focusin", dismiss);
    };
  }, [open]);
  return (
    <nav className="site-nav" ref={nav} aria-label="Main">
      <button
        ref={trigger}
        aria-controls="home-links"
        type="button"
        aria-label={open ? "Close menu" : "Open menu"}
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        {open ? <X /> : <Bars />}
      </button>
      <div id="home-links" data-open={open}>
        {children}
      </div>
    </nav>
  );
}
