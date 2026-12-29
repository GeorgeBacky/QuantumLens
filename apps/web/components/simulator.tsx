"use client";
import {
  ArrowDown,
  ArrowRightLeft,
  BookOpen,
  Fingerprint,
  LockKeyhole,
  Moon,
  Sun,
  Wallet,
} from "lucide-react";
import { MotionConfig } from "motion/react";
import { useEffect, useRef, useState } from "react";
import { Brand } from "@/components/brand";
import { Flow } from "@/components/flow";
import { Guide } from "@/components/guide";
import { Inspector } from "@/components/inspector";
import { Menu } from "@/components/menu";
import { Migration } from "@/components/migration";
import { PrivacyCenter } from "@/components/privacy-center";
import { Compare } from "@/components/proposal";
import { Report } from "@/components/report";
import { Resources } from "@/components/resources";
import { type PreviewRoute, Setup } from "@/components/setup";
import { Button } from "@/components/ui/button";
import { WalletAnalysis } from "@/components/wallet-analysis";
import { examples } from "@/generated/examples";
import { draftFrom, hasChanges, useSession } from "@/lib/session";

const tools = [
  "inspector",
  "privacy",
  "guide",
  "developers",
  "readiness",
  "wallet",
  "migration",
] as const;
type Tool = (typeof tools)[number];
type Page = "simulator" | Tool;
const titles = {
  simulator: "QuantumLens | Zcash Transaction Privacy Simulator",
  inspector: "Address inspector | QuantumLens",
  privacy: "Privacy center | QuantumLens",
  guide: "How it works | QuantumLens",
  developers: "Developer SDK | QuantumLens",
  readiness: "Wallet readiness | QuantumLens",
  wallet: "Wallet analysis | QuantumLens",
  migration: "Migration simulator | QuantumLens",
};

export default function Simulator({
  standalone = false,
  initialPage = "simulator",
}: {
  standalone?: boolean;
  initialPage?: Exclude<Page, "privacy">;
}) {
  const [lesson, setLesson] = useState<keyof typeof examples>("shielding");
  const [page, setPage] = useState<Page>(initialPage);
  const [returning, setReturning] = useState(false);
  const firstView = useRef(true);
  const pending = useRef<PreviewRoute | null>(null);
  const [light, setLight] = useState(false);
  const [session, setSession] = useState(0);
  const [notice, setNotice] = useState("");
  const report = useRef<HTMLElement>(null);
  const position = useRef<{ top: number; trigger: string; reading: number } | null>(null);
  useEffect(() => {
    if (standalone) return;
    function openExample(event?: HashChangeEvent) {
      // Only a new preset changes a draft. Returning from a tool keeps the current payment.
      if (event && new URL(event.oldURL).pathname !== "/simulator/") return;
      const { hash } = window.location;
      if (hash !== "#shielding-example" && hash !== "#shielded-example") return;
      const example = hash === "#shielding-example" ? examples.shielding : examples.shielded;
      useSession.getState().commit(example, true);
      setNotice("");
      setSession((n) => n + 1);
    }
    openExample();
    window.addEventListener("hashchange", openExample);
    return () => window.removeEventListener("hashchange", openExample);
  }, [standalone]);
  const { edit, reset, report: payment, draft, isExample } = useSession();
  const preview = useRef<(route: PreviewRoute) => void>(null);
  const changed = useSession(hasChanges);
  const setup = useRef<HTMLElement>(null);
  function reveal(target: HTMLElement | null) {
    target?.scrollIntoView({
      block: "start",
      behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches
        ? "instant"
        : "smooth",
    });
    target?.focus({ preventScroll: true });
  }
  function undo() {
    edit(draftFrom(payment));
    setSession((n) => n + 1);
    setNotice("Changes undone");
    report.current?.focus({ preventScroll: true });
  }
  function clear() {
    reset();
    setSession((n) => n + 1);
    setNotice(page === "privacy" ? "Session cleared" : "Example restored");
    setLesson("shielding");
    requestAnimationFrame(() => setup.current?.focus({ preventScroll: true }));
  }
  useEffect(() => {
    const forget = () => {
      useSession.getState().reset();
      pending.current = null;
      setLesson("shielding");
      setSession((n) => n + 1);
      setNotice("");
    };
    window.addEventListener("pagehide", forget);
    return () => window.removeEventListener("pagehide", forget);
  }, []);
  useEffect(() => {
    if (!notice) return;
    const timeout = setTimeout(() => setNotice(""), 2600);
    return () => clearTimeout(timeout);
  }, [notice]);
  useEffect(() => {
    document.documentElement.dataset.theme = light ? "light" : "dark";
  }, [light]);
  // Page changes are local, even on file://. Never put inputs or results in history.
  function openPage(target: Tool, trigger: string) {
    if (target === "guide") setLesson("shielding");
    position.current = { top: window.scrollY, trigger, reading: 0 };
    window.history.pushState(
      { fromSimulator: true },
      "",
      standalone ? `#${target}` : `/${target}/`,
    );
    setReturning(true);
    setPage(target);
  }
  function switchWalletPage(target: "wallet" | "readiness" | "migration") {
    const url = standalone ? `#${target}` : `/${target}/`;
    // Discard tool inputs on exit. Preserve the simulator's single Back step.
    if (returning) window.history.replaceState({ fromSimulator: true }, "", url);
    else window.history.pushState(null, "", url);
    setPage(target);
  }
  useEffect(() => {
    function navigate() {
      const { hash, pathname } = window.location;
      const legacy = !standalone && pathname === "/simulator/" && hash === "#inspector";
      if (legacy) window.history.replaceState(null, "", "/inspector/");
      const next = legacy
        ? "inspector"
        : (tools.find((tool) => (standalone ? hash === `#${tool}` : pathname === `/${tool}/`)) ??
          "simulator");
      if (next !== "simulator") {
        if (!window.history.state?.fromSimulator) position.current = null;
        setReturning(Boolean(position.current));
      } else if (
        position.current &&
        (document.getElementById("privacy-main") || document.getElementById("guide-main"))
      ) {
        position.current.reading = window.scrollY;
      }
      setPage(next);
    }
    navigate();
    window.addEventListener("popstate", navigate);
    window.addEventListener("hashchange", navigate);
    return () => {
      window.removeEventListener("popstate", navigate);
      window.removeEventListener("hashchange", navigate);
    };
  }, [standalone]);
  useEffect(() => {
    document.title =
      standalone && page === "simulator" ? "QuantumLens | Offline Zcash simulator" : titles[page];
    if (firstView.current) {
      firstView.current = false;
      return;
    }
    const saved = position.current;
    if (page === "simulator" && pending.current) {
      // The setup and its validation callback are mounted again.
      const route = pending.current;
      pending.current = null;
      setup.current?.scrollIntoView({ block: "start", behavior: "instant" });
      preview.current?.(route);
      return;
    }
    const frame = requestAnimationFrame(() => {
      const top = page === "simulator" ? saved?.top : page === "inspector" ? 0 : saved?.reading;
      window.scrollTo({ top: top ?? 0, behavior: "instant" });
      let id = saved?.trigger ?? "simulator-title";
      if (page === "privacy") id = top ? "privacy-main" : "pc-title";
      if (page === "guide") id = top ? "guide-main" : "guide-title";
      if (page === "developers" || page === "readiness") id = "resource-title";
      if (page === "wallet") id = "wallet-title";
      if (page === "migration") id = "migration-title";
      if (page === "inspector")
        id =
          saved?.trigger === "setup-inspector" && !matchMedia("(pointer: coarse)").matches
            ? "address"
            : "inspect-title";
      const control = document.getElementById(id);
      const target = control?.getClientRects().length
        ? control
        : document.querySelector<HTMLButtonElement>(".site-nav > button");
      target?.focus({ preventScroll: true });
    });
    return () => cancelAnimationFrame(frame);
  }, [page, standalone]);
  function back() {
    if (returning) window.history.back();
    else {
      window.history.pushState(null, "", standalone ? "#simulator" : "/simulator/");
      setPage("simulator");
    }
  }
  function result() {
    setNotice("Simulation complete");
    if (window.innerWidth <= 820 || (report.current?.getBoundingClientRect().top ?? 0) < 0)
      reveal(report.current);
    else report.current?.focus({ preventScroll: true });
  }
  if (page === "migration")
    return <Migration key={session} standalone={standalone} returning={returning} back={back} />;
  if (page === "wallet")
    return (
      <WalletAnalysis
        key={session}
        standalone={standalone}
        back={back}
        returning={returning}
        readiness={() => switchWalletPage("readiness")}
        openMigration={() => switchWalletPage("migration")}
      />
    );
  if (page === "developers" || page === "readiness")
    return (
      <Resources
        developer={page === "developers"}
        openAnalysis={() => switchWalletPage("wallet")}
        openMigration={() => switchWalletPage("migration")}
        standalone={standalone}
        back={back}
        returning={returning}
        key={session + page}
      />
    );
  if (page === "guide")
    return (
      <Guide
        standalone={standalone}
        returning={returning}
        back={back}
        lesson={lesson}
        select={setLesson}
        openExample={
          !returning && !changed && isExample
            ? () => {
                useSession.getState().commit(examples[lesson], true);
                back();
              }
            : undefined
        }
      />
    );
  if (page === "inspector")
    return (
      <Inspector
        key={session}
        standalone={standalone}
        returning={returning}
        back={back}
        apply={(route) => {
          setNotice("");
          pending.current = route;
          back();
        }}
      />
    );
  if (page === "privacy")
    return (
      <PrivacyCenter
        active={{
          standalone,
          back,
          clear: () => {
            clear();
            back();
          },
        }}
      />
    );
  return (
    <MotionConfig reducedMotion="user">
      <header className="site-header frame">
        <a className="skip-link" href="#simulator">
          Skip to content
        </a>
        {standalone ? (
          <Brand />
        ) : (
          <a className="inline-flex" href="/" aria-label="QuantumLens home">
            <Brand />
          </a>
        )}
        <Menu>
          <button type="button" id="nav-guide" onClick={() => openPage("guide", "nav-guide")}>
            How it works
          </button>
          <button
            id="nav-inspector"
            type="button"
            onClick={() => openPage("inspector", "nav-inspector")}
          >
            Address inspector
          </button>
          <button type="button" id="nav-privacy" onClick={() => openPage("privacy", "nav-privacy")}>
            Privacy center
          </button>
        </Menu>
        <div className="actions">
          <button
            type="button"
            id="local-privacy"
            onClick={() => openPage("privacy", "local-privacy")}
            className="local"
            aria-label="Local only"
          >
            <i />
            <span>Local only</span>
          </button>
          <Button
            variant="ghost"
            className="theme"
            onClick={() => setLight(!light)}
            aria-label={light ? "Switch to dark theme" : "Switch to light theme"}
          >
            {light ? <Moon size={20} /> : <Sun size={20} />}
          </Button>
        </div>
      </header>
      <main id="simulator" className="frame">
        <div className="intro">
          <div className="intro-copy">
            <h1 className="ts-title" id="simulator-title" tabIndex={-1}>
              Transaction <span>privacy simulator.</span>
            </h1>
            <p>See what anyone could learn about your Zcash payment from the blockchain.</p>
          </div>
          <Flow
            key={session}
            report={changed ? { from: draft.from, to: draft.to, amount: null } : payment}
            pending={changed}
          />
          <button
            className="jump"
            type="button"
            onClick={() => reveal(changed ? setup.current : report.current)}
          >
            {changed ? "Edit draft" : isExample ? "View example report" : "View payment report"}{" "}
            <ArrowDown size={16} />
          </button>
        </div>
        <div className="workspace">
          <Setup
            ref={setup}
            preview={preview}
            inspect={() => openPage("inspector", "setup-inspector")}
            key={session}
            reset={clear}
            onResult={result}
          />
          <Report ref={report} notice={notice} onUndo={undo} onEdit={() => reveal(setup.current)} />
        </div>
        <Compare
          key={`${session}-${draft.from}-${draft.to}-${payment.from}-${payment.to}`}
          from={draft.from}
          to={draft.to}
          openWallet={() => openPage("readiness", "wallet-link")}
        />
        <footer className="sim-footer">
          <span>
            <Fingerprint size={18} />
            Privacy Matters.
          </span>
          <button type="button" id="dev-link" onClick={() => openPage("developers", "dev-link")}>
            Developers
          </button>
          <button
            type="button"
            id="analyze-pools"
            onClick={() => openPage("wallet", "analyze-pools")}
          >
            <Wallet size={16} /> Analyze wallet pools
          </button>
          <button
            type="button"
            id="migration-link"
            onClick={() => openPage("migration", "migration-link")}
          >
            <ArrowRightLeft size={16} /> Migration simulator
          </button>
          <button
            type="button"
            id="footer-guide"
            className="learn"
            onClick={() => openPage("guide", "footer-guide")}
          >
            <BookOpen size={16} />
            How to read your report
          </button>
          <button
            type="button"
            id="footer-privacy"
            onClick={() => openPage("privacy", "footer-privacy")}
          >
            <LockKeyhole size={15} />
            All analysis runs on your device
          </button>
        </footer>
      </main>
    </MotionConfig>
  );
}
