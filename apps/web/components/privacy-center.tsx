"use client";

import type { PrivacyReport } from "@quantumlens/core";
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  Check,
  CircleCheck,
  Download,
  EyeOff,
  FileDown,
  Globe,
  History,
  LaptopMinimalCheck,
  LockKeyhole,
  RotateCcw,
  ScanLine,
  ShieldCheck,
  Trash2,
  Wallet,
} from "lucide-react";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { analyze } from "@/lib/analysis";
import { hasChanges, useSession } from "@/lib/session";
import { Brand } from "./brand";
import { HeroArt } from "./home/hero-art";
import { ToolHeader } from "./tool-header";
import { Button } from "./ui/button";

const chapters = [
  ["data", "Your data"],
  ["verify", "Verify it"],
  ["offline", "Offline"],
  ["session", "Your session"],
] as const;
const timeline = [
  [
    ScanLine,
    "When you check an address",
    "Paste a public Zcash address or select a QR image. Your browser reads the image on this device. A successful check clears the text and shows the payment types. If the check fails, you can fix or clear the text. Never enter private keys or a recovery phrase.",
  ],
  [
    ArrowRight,
    "When you choose a payment type",
    "Only the sender and recipient types pass to the simulator. The address itself never appears in the report or in the page URL.",
  ],
  [
    LaptopMinimalCheck,
    "When you run a simulation",
    "This tab holds the amount, address types and latest report in memory. Payment comparisons and answers about wallet support stay in memory while their tool is open. QuantumLens keeps no list of past payments.",
  ],
  [
    Wallet,
    "When you review wallet pools",
    "Your answers stay in this tab. A local worker reads only the summary file you select. Clear the review or leave Wallet analysis to discard the answers and report. The original file stays on your device. Never choose a backup or key file.",
  ],
  [
    Trash2,
    "When you finish",
    "Clear session replaces your draft and report with the built-in example. The app also resets when the browser tells it you’re leaving. On a shared device, clear the session yourself before you leave.",
  ],
] as const;

function ShieldStill() {
  return (
    <svg className="shield-still" aria-hidden="true" viewBox="-320 -215 640 430" fill="none">
      <g stroke="currentColor">
        {Array.from({ length: 19 }, (_, i) => i).map((i) => (
          <ellipse
            key={i * 2 + 124}
            rx={198 + i * 3}
            ry={62 + i * 2}
            transform={`rotate(${i * 0.64 - 27})`}
            strokeWidth=".7"
            opacity={i % 5 ? 0.27 : 0.8}
          />
        ))}
      </g>
      <g transform="rotate(6)">
        <path
          d="M0-136Q70-92 112-93V-9Q107 78 0 142Q-107 78-112-9V-93Q-70-92 0-136Z"
          stroke="currentColor"
          strokeWidth="9"
          fill="#141414"
        />
        <path
          d="M0-117Q60-81 96-80V-10Q88 66 0 122Q-88 66-96-10V-80Q-60-81 0-117Z"
          stroke="currentColor"
          strokeWidth="2"
        />
        <LockKeyhole x="-65" y="-75" size={130} strokeWidth={1.6} />
      </g>
    </svg>
  );
}

function LocalCheck() {
  const [blocking, setBlocking] = useState<boolean>();
  const [result, setResult] = useState<"ready" | "running" | "failed" | PrivacyReport>("ready");
  const cancel = useRef<() => void>(undefined);
  useEffect(() => {
    // Read the delivered policy. No test requests or storage probes.
    const rule = document.querySelector<HTMLMetaElement>(
      'meta[http-equiv="Content-Security-Policy" i]',
    )?.content;
    setBlocking(
      rule?.split(";").some((item) => /^connect-src\s+'none'$/i.test(item.trim())) ?? false,
    );
    return () => cancel.current?.();
  }, []);
  function run() {
    if (result === "running") return;
    setResult("running");
    cancel.current = analyze(
      { type: "simulate", scenario: { from: "shielded", to: "transparent", amount: "1.50" } },
      (answer) => {
        setResult(answer.type === "simulation" ? answer.report : "failed");
      },
    );
  }
  const done = typeof result === "object";
  return (
    <div className="local-check">
      <h3>
        <LaptopMinimalCheck /> Sample payment
      </h3>
      <div className="check-path">
        <span>
          <ShieldCheck size={19} />
          Shielded
        </span>
        <ArrowRight size={17} />
        <span>Transparent</span>
      </div>
      <p className="check-amount">
        1.50 <span>ZEC</span>
      </p>
      <div aria-live="polite">
        {done && (
          <div className="check-answer">
            <h4>
              <CircleCheck size={18} /> Sample complete
            </h4>
            <dl>
              {(
                [
                  ["Sender address", result.visibility.sender],
                  ["Recipient address", result.visibility.recipient],
                  ["Amount", result.visibility.amount],
                ] as const
              ).map(([field, value]) => (
                <div key={field}>
                  <dt>{field}</dt>
                  <dd data-value={value}>{value}</dd>
                </div>
              ))}
            </dl>
          </div>
        )}
        {result === "failed" && (
          <p role="alert">
            The local check couldn’t run. Your browser needs to support WebAssembly and web workers.
          </p>
        )}
      </div>
      <Button size="lg" className="ts-button" onClick={run} disabled={result === "running"}>
        <span>{done ? "Run again" : result === "running" ? "Running…" : "Run sample"}</span>
        {done ? <RotateCcw size={17} /> : <ArrowRight size={18} />}
      </Button>
      <p className="small-print">This uses example data and leaves your payment untouched.</p>
      {blocking !== undefined && (
        <div className="policy-check" data-active={blocking}>
          <strong>
            {blocking && <Check size={17} />}{" "}
            {blocking ? "Script connections restricted" : "No connection rule detected"}
          </strong>
          <p>
            {blocking ? (
              <>
                This page sets <code>connect-src 'none'</code>. It tells your browser to block calls
                like fetch and WebSocket. Pages and downloads can still load.
              </>
            ) : (
              "This page doesn’t declare the usual connection restriction. Use the standalone file with your network disconnected."
            )}
          </p>
        </div>
      )}
    </div>
  );
}

type ActiveSession = { back: () => void; clear: () => void; standalone: boolean };
function SessionControls({ active }: { active?: ActiveSession }) {
  const changed = useSession(hasChanges);
  const example = useSession((state) => state.isExample);
  return (
    <section
      id="session"
      tabIndex={-1}
      className="home-width pc-session"
      aria-labelledby="session-title"
    >
      <div className="home-copy">
        <h2 id="session-title">Your session.</h2>
        <p>
          {active
            ? "Clearing this tab replaces the current payment and report with the original example. It doesn’t clear your clipboard, browser history or other tabs."
            : "To remove a draft or report, open Privacy center in the simulator tab that holds it and choose Clear session. This page can’t access a different tab."}
        </p>
      </div>
      <div className="pc-controls">
        <strong>
          <History size={21} />
          {active
            ? changed
              ? "You have an edited payment"
              : example
                ? "You’re viewing an example"
                : "A report is in this tab"
            : "No simulation in this tab"}
        </strong>
        {active ? (
          <>
            <button type="button" className="pc-clear" onClick={active.clear}>
              <Trash2 size={18} /> Clear session
            </button>
            <button type="button" className="pc-link" onClick={active.back}>
              <ArrowLeft size={17} /> Keep my session and go back
            </button>
          </>
        ) : (
          <Button asChild size="lg" className="ts-button">
            <a href="/simulator/">
              <span>Open simulator</span>
              <ArrowRight size={18} />
            </a>
          </Button>
        )}
      </div>
    </section>
  );
}

// In the simulator, scrolling must not create history entries that get in
// the way of returning to the payment. The standalone page uses native anchors.
function Chapter({
  id,
  active,
  children,
  className,
  primary,
}: {
  id: string;
  active?: ActiveSession;
  children: ReactNode;
  className?: string;
  primary?: boolean;
}) {
  function jump() {
    const target = document.getElementById(id);
    target?.focus({ preventScroll: true });
    target?.scrollIntoView();
  }
  const control = active ? (
    <button type="button" className={className} onClick={jump}>
      {children}
    </button>
  ) : (
    <a className={className} href={`#${id}`}>
      {children}
    </a>
  );
  return primary ? (
    <Button asChild size="lg" className="ts-button">
      {control}
    </Button>
  ) : (
    control
  );
}

export function PrivacyCenter({ active }: { active?: ActiveSession }) {
  const standalone = active?.standalone;
  const [file, setFile] = useState(false);
  useEffect(() => {
    setFile(location.protocol === "file:");
  }, []);
  return (
    <div className="landing tool-page privacy-page" id="privacy-top" tabIndex={-1}>
      <Chapter className="skip-link" id="privacy-main" active={active}>
        Skip to content
      </Chapter>
      <ToolHeader standalone={standalone} back={active?.back}>
        {chapters.map(([id, label]) => (
          <Chapter id={id} active={active} key={id}>
            {label}
          </Chapter>
        ))}
      </ToolHeader>
      <main id="privacy-main" tabIndex={-1}>
        <section className="home-hero home-width" aria-labelledby="pc-title">
          <div className="hero-message">
            <div className="pc-name">
              <LockKeyhole size={17} /> Privacy center
            </div>
            <h1 className="ts-title" id="pc-title" tabIndex={-1}>
              Your inputs
              <br />
              <span>stay here.</span>
            </h1>
            <p>
              {file
                ? "You’re running a saved copy. QuantumLens checks addresses and amounts in this tab without a website visit."
                : "QuantumLens checks Zcash addresses and amounts in this tab. The website host can see your visit. Your entries stay on your device."}
            </p>
            <div className="hero-actions">
              <Chapter primary id="data" active={active}>
                <span>Follow your data</span>
                <ArrowDown size={19} />
              </Chapter>
              <Chapter className="example-link" id="verify" active={active}>
                Verify it yourself
              </Chapter>
            </div>
          </div>
          <HeroArt model="shield">
            <ShieldStill />
          </HeroArt>
        </section>
        <section className="home-width trust" aria-label="Privacy at a glance">
          <div>
            <Wallet />
            <div>
              <h2>No wallet access</h2>
              <p>No keys, signatures or payments.</p>
            </div>
          </div>
          <div>
            <EyeOff />
            <div>
              <h2>No tracking</h2>
              <p>No analytics or tracking cookies.</p>
            </div>
          </div>
          <div>
            <History />
            <div>
              <h2>No saved history</h2>
              <p>Your work stays in this tab.</p>
            </div>
          </div>
        </section>
        <section
          id="data"
          className="home-width pc-timeline"
          tabIndex={-1}
          aria-labelledby="data-title"
        >
          <div className="home-copy">
            <h2 id="data-title">Where does my data go?</h2>
            <p>Follow a payment from the first address check to the moment you clear this tab.</p>
            <Chapter className="pc-link" id="session" active={active}>
              Manage your session <ArrowDown size={16} />
            </Chapter>
          </div>
          <ol>
            {timeline.map(([Icon, title, text]) => (
              <li key={title}>
                <div>
                  <Icon size={22} />
                </div>
                <div>
                  <h3>{title}</h3>
                  <p>{text}</p>
                </div>
              </li>
            ))}
          </ol>
        </section>
        <section className="pc-boundary" aria-labelledby="limits-title">
          <div className="home-width">
            <h2 id="limits-title">What others can see.</h2>
            <div className="pc-limits">
              <div>
                <Globe />
                <h3>The website host</h3>
                <p>
                  When you load the site or download the file, the host can see your IP address, the
                  time and the files you request. The host may keep access logs.
                  {!standalone &&
                    " The network dashboard separately requests public statistics from this host. It never shares your simulator entries."}
                </p>
              </div>
              <div>
                <LaptopMinimalCheck />
                <h3>Your browser and device</h3>
                <p>
                  Your browser may keep a record of your visit or download. Your clipboard can keep
                  a copied address, and extensions with permission may read the page.
                </p>
              </div>
              <div>
                <Wallet />
                <h3>The Zcash network</h3>
                <p>
                  A simulation never reaches the blockchain. A real wallet payment is separate. Its
                  public details depend on how the wallet builds it. Check the wallet preview before
                  sending.
                </p>
              </div>
            </div>
          </div>
        </section>
        <section
          id="verify"
          tabIndex={-1}
          className="home-width home-split pc-proof"
          aria-labelledby="verify-title"
        >
          <div className="home-copy">
            <h2 id="verify-title">Try it without a connection.</h2>
            <p>
              Once this page loads, disconnect from the internet and run the sample. It uses the
              same local engine as the simulator.
            </p>
            <p>
              If you get a result while disconnected, you’ve seen the calculation work on this
              device. The result describes a hypothetical payment. No ZEC moves.
            </p>
          </div>
          <LocalCheck />
        </section>
        <section aria-labelledby="check-title" className="pc-network home-width">
          <div>
            <h2 id="check-title">Want to check the network too?</h2>
            <p>For a closer look, try this in a desktop browser while connected.</p>
          </div>
          <ol>
            <li>
              Open your browser’s developer tools and select <strong>Network</strong>.
            </li>
            <li>Clear the request list, then run the sample above again.</li>
            <li>
              Look for new HTTP or WebSocket requests. You should see none from the simulation. A{" "}
              <code>blob:</code> entry is a temporary program running in your tab.
            </li>
          </ol>
        </section>
        <section id="offline" tabIndex={-1} className="pc-offline" aria-labelledby="offline-title">
          <div className="home-width home-split">
            <div className="pc-file" aria-hidden="true">
              <svg aria-hidden="true" viewBox="-220 -135 440 270" fill="none">
                {Array.from({ length: 26 }, (_, n) => n).map((n) => (
                  <ellipse
                    key={n * 2 + 60}
                    rx={96 + n * 4.2}
                    ry={68 - n * 1.35}
                    transform={`rotate(${n * 2.15 - 27})`}
                    stroke="currentColor"
                    strokeWidth=".9"
                    opacity={n % 4 === 0 ? 0.8 : 0.38}
                  />
                ))}
              </svg>
              <div>
                <FileDown strokeWidth={1.45} />
                <span>QuantumLens.html</span>
              </div>
            </div>
            <div className="home-copy">
              <h2 id="offline-title">{standalone ? "One portable file." : "Take it offline."}</h2>
              <p>
                {standalone
                  ? file
                    ? "You opened the standalone file from your device. You can disconnect and reopen it without visiting the website."
                    : "This is the standalone edition. Save this file locally and open the saved copy while disconnected."
                  : "Save both simulators, the address inspector and the wallet tools in one HTML file. Disconnect, then open it in your browser. The live network dashboard stays on the website."}
              </p>
              {!standalone && (
                <a className="pc-link" href="/QuantumLens.html" download="QuantumLens.html">
                  <Download size={18} />
                  Download offline simulator
                </a>
              )}
              <p className="small-print">
                The file contains the app and built-in examples. It doesn’t include your entries.
                Only open copies from a source you trust.
                {!standalone && (
                  <>
                    {" "}
                    <a href="/SHA256SUMS.txt" download="SHA256SUMS.txt" className="underline">
                      Download SHA-256 checksum
                    </a>{" "}
                    to check for file changes. This unsigned checksum cannot verify the publisher.
                  </>
                )}
              </p>
            </div>
          </div>
        </section>
        <SessionControls active={active} />
      </main>
      <footer className="home-width home-footer">
        <Brand />
        <span>Privacy Matters.</span>
        <Chapter id="privacy-top" active={active}>
          Back to top <ArrowUp size={16} />
        </Chapter>
      </footer>
    </div>
  );
}
