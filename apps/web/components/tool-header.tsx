"use client";

import { ArrowLeft, ArrowUpRight } from "lucide-react";
import { type ReactNode, useEffect, useState } from "react";
import { Brand } from "./brand";
import { Menu } from "./menu";

export function ToolHeader({
  children,
  standalone,
  back,
  returning = Boolean(back),
}: {
  children: ReactNode;
  standalone?: boolean;
  back?: () => void;
  returning?: boolean;
}) {
  // Local navigation needs the in-memory draft and history handlers.
  const [ready, setReady] = useState(false);
  useEffect(() => setReady(true), []);
  const label = returning ? "Back to simulator" : "Open simulator";
  const action = (
    <>
      {returning && <ArrowLeft size={17} />}
      <span>
        <span className="nav-verb">{returning ? "Back to " : "Open "}</span>simulator
      </span>
      {!returning && <ArrowUpRight size={17} />}
    </>
  );
  return (
    <header className="site-header home-width">
      {standalone ? (
        <Brand />
      ) : (
        <a href="/" aria-label="QuantumLens home">
          <Brand />
        </a>
      )}
      <Menu>{children}</Menu>
      {back ? (
        <button
          type="button"
          className="nav-launch"
          onClick={back}
          aria-label={label}
          disabled={!ready}
        >
          {action}
        </button>
      ) : (
        <a className="nav-launch" href="/simulator/" aria-label={label}>
          {action}
        </a>
      )}
    </header>
  );
}
