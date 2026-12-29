import { ArrowLeft, ArrowUpRight } from "lucide-react";
import type { ReactNode } from "react";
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
        <button type="button" className="nav-launch" onClick={back} aria-label={label}>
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
