"use client";

import type { WalletAssessment, WalletFinding, WalletPool, WalletSummary } from "@quantumlens/core";
import {
  ArrowDown,
  ArrowRight,
  ArrowUp,
  ArrowUpRight,
  CirclePlay,
  FileDown,
  FileUp,
  LockKeyhole,
  RotateCcw,
  ShieldCheck,
  Wallet,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { walletExample as example } from "@/generated/wallet-example";
import { type AnalysisRequest, analyze } from "@/lib/analysis";
import { useHydrated } from "@/lib/use-hydrated";
import { Brand } from "./brand";
import { HeroArt } from "./home/hero-art";
import { ToolHeader } from "./tool-header";
import { Button } from "./ui/button";

const blank: WalletSummary = {
  schemaVersion: 1,
  network: "mainnet",
  syncComplete: null,
  pools: { transparent: null, sapling: null, orchard: null, ironwood: null, sprout: null },
};
const names: Record<WalletPool, string> = {
  transparent: "Transparent",
  ironwood: "Ironwood",
  sapling: "Sapling",
  orchard: "Orchard",
  sprout: "Sprout",
};
const poolNotes: Record<WalletPool, string> = {
  transparent: "Includes PQ transparent",
  ironwood: "Shielded",
  sapling: "Shielded",
  orchard: "Older shielded pool",
  sprout: "Legacy pool",
};
const findings: Record<WalletFinding, [string, string]> = {
  confirmSync: [
    "Check wallet sync first",
    "Look for a sync indicator in your wallet. Until you can confirm it has caught up with the network, its balance breakdown may be incomplete.",
  ],
  finishSync: [
    "Finish syncing first",
    "Let your wallet catch up with the network, then check its balance breakdown again. You can edit your answers here.",
  ],
  publicFunds: [
    "Transparent funds are visible",
    "Anyone can read the address and amount on the blockchain. This also applies to post-quantum transparent addresses. Check the source your wallet selects before sending.",
  ],
  saplingLimits: [
    "Check your Sapling options",
    "Since NU8, new value cannot enter Sapling from another pool. Existing ZEC can leave. Check your wallet’s Ironwood support and review what a transfer could reveal.",
  ],
  orchardLimits: [
    "Orchard has different rules",
    "Funds can leave the old Orchard pool. It no longer accepts new value or payments between users. An Orchard receiver in an address can still receive in Ironwood.",
  ],
  shieldedFunds: [
    "Check the destination pool",
    "An Ironwood payment that stays in Ironwood can keep both addresses and the amount hidden on the blockchain. Check the recipient and change in the wallet preview.",
  ],
  sproutLimits: [
    "Sprout needs a separate check",
    "NU7 retired the transaction format required to spend Sprout funds. If your wallet lists Sprout, confirm the label with its official support team. Never share keys or recovery words.",
  ],
  missingPools: [
    "Some balances are unknown",
    "Keep these as Unsure until your wallet shows a breakdown. An address alone can’t tell you which pools hold funds.",
  ],
  noneReported: [
    "No funds reported",
    "Your answers show no funds in these five categories. This review cannot verify a zero balance. Check the account and sync status in your wallet.",
  ],
};
const sourceLabels = {
  example: "Example report",
  editedExample: "Edited example",
  manual: "Your answers",
  imported: "Imported summary",
  editedImport: "Edited summary",
};
type Origin = keyof typeof sourceLabels;
function go(id: string) {
  const target = document.getElementById(id);
  target?.focus({ preventScroll: true });
  target?.scrollIntoView({ block: "start" });
}
function StillWallet() {
  return (
    <svg
      viewBox="-248 -167 496 334"
      fill="none"
      stroke="currentColor"
      className="shield-still"
      aria-hidden="true"
    >
      <g transform="rotate(-20)" opacity=".55">
        {[154, 168, 181, 212].map((r) => (
          <ellipse key={r} rx={r} ry={r * 0.33} />
        ))}
      </g>
      <g transform="rotate(-5)" fill="var(--panel)" strokeWidth="3">
        <rect x="-89" y="-89" width="172" height="106" rx="8" transform="rotate(-14)" />
        <rect x="-89" y="-76" width="178" height="102" rx="8" fill="currentColor" />
        <rect x="-105" y="-61" width="210" height="146" rx="18" />
        <rect x="-98" y="-54" width="196" height="132" rx="12" strokeWidth="1" />
        <rect x="41" y="-10" width="71" height="44" rx="18" />
        <circle cx="64" cy="12" r="9" fill="currentColor" />
        <path d="M-32 -31V-18M-32 40V55M-62 -18H-6L-58 40H-2" strokeWidth="12" fill="none" />
      </g>
    </svg>
  );
}

function Answer({
  title,
  note,
  value,
  choose,
}: {
  title: string;
  note: string;
  value: boolean | null;
  choose: (answer: boolean | null) => void;
}) {
  const ready = useHydrated();
  return (
    <fieldset className="wallet-answer" aria-label={title} disabled={!ready}>
      <div className="answer-layout">
        <div>
          <strong>{title}</strong>
          <small>{note}</small>
        </div>
        <div className="answer-options">
          {(
            [
              ["Yes", true],
              ["No", false],
              ["Unsure", null],
            ] as const
          ).map(([label, answer]) => (
            <label key={label}>
              <input
                type="radio"
                name={title}
                autoComplete="off"
                value={label}
                checked={value === answer}
                onChange={() => choose(answer)}
              />
              <span>{label}</span>
            </label>
          ))}
        </div>
      </div>
    </fieldset>
  );
}

const labels = { public: "Public", unknown: "Unknown", inferable: "Inferable", hidden: "Hidden" };
function WalletReport({
  review,
  origin,
  clear,
}: {
  review: WalletAssessment;
  origin: Origin;
  clear: () => void;
}) {
  const { status, examples, unknown } = review;
  return (
    <section
      id="wallet-report"
      aria-labelledby="review-title"
      className="wallet-section"
      tabIndex={-1}
    >
      <div className="wallet-columns">
        <div>
          <span className="pc-name">
            <ShieldCheck size={19} />
            {sourceLabels[origin]}
          </span>
          <h2 id="review-title">
            {status === "syncRequired"
              ? "Sync needed."
              : status === "partial"
                ? "Partial review."
                : "Pool review."}
          </h2>
          <p>
            {status === "syncRequired"
              ? "Pool details are on hold until sync is confirmed."
              : origin === "example"
                ? "This example uses fictional answers. Try editing a pool to see how the report changes."
                : "This review uses the information you supplied. It can’t check your wallet, funds or identity."}
          </p>
          <div className="review-actions">
            <Button className="home-text-link" variant="link" onClick={() => go("wallet-answers")}>
              Edit answers <ArrowUp size={16} />
            </Button>
            <Button className="home-text-link" variant="link" onClick={clear}>
              <RotateCcw size={16} /> Clear review
            </Button>
          </div>
        </div>
        <ol className="wallet-findings">
          {review.findings.map((item, index) => (
            <li key={item}>
              <span aria-hidden="true">{String(index + 1).padStart(2, "0")}</span>
              <div>
                <h3>{findings[item][0]}</h3>
                {item === "missingPools" && (
                  <strong>{unknown.map((key) => names[key]).join(" · ")}</strong>
                )}
                <p>{findings[item][1]}</p>
              </div>
            </li>
          ))}
        </ol>
      </div>
      {examples.length > 0 && (
        <div className="wallet-routes">
          <h3>What would a payment to Ironwood show?</h3>
          <p>
            Each row models one payment from a source you marked Yes to one Ironwood recipient, with
            no change. Your wallet may build a different transaction.
          </p>
          <table>
            <caption className="sr-only">What a public observer could see in each example</caption>
            <thead>
              <tr>
                <th scope="col">From</th>
                <th scope="col">Sender</th>
                <th scope="col">Recipient</th>
                <th scope="col">Amount</th>
                <th scope="col">Fee</th>
              </tr>
            </thead>
            <tbody>
              {examples.map((row) => (
                <tr key={row.from}>
                  <th scope="row">{names[row.from]}</th>
                  {(["sender", "recipient", "amount", "fee"] as const).map((key) => (
                    <td key={key} data-level={row[key]}>
                      {labels[row[key]]}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
          <p>
            <b>Inferable</b> means someone could work out the amount from the public total entering
            a pool. <b>Hidden</b> means the detail isn’t directly visible on the blockchain. Timing
            and other public clues can still connect payments.
          </p>
        </div>
      )}
    </section>
  );
}

export function WalletAnalysis({
  standalone,
  returning,
  back,
  readiness,
  openMigration,
}: {
  standalone: boolean;
  returning: boolean;
  back: () => void;
  readiness: () => void;
  openMigration: () => void;
}) {
  const ready = useHydrated();
  const [summary, setSummary] = useState(blank);
  const [origin, setOrigin] = useState<Origin>("manual");
  const [review, setReview] = useState<WalletAssessment>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const cancel = useRef<() => void>(undefined);
  useEffect(() => () => cancel.current?.(), []);
  useEffect(() => {
    if (review) go("wallet-report");
    else if (error) go("wallet-error");
  }, [review, error]);
  function reset() {
    cancel.current?.();
    setReview(undefined);
    setBusy(false);
    setError("");
  }
  function clear() {
    reset();
    setSummary(blank);
    setOrigin("manual");
    go("wallet-answers");
  }
  function edit(value: WalletSummary) {
    reset();
    setSummary(value);
    if (origin === "example") setOrigin("editedExample");
    if (origin === "imported") setOrigin("editedImport");
  }
  function run(request: AnalysisRequest, source: Origin) {
    reset();
    setBusy(true);
    setOrigin(source);
    cancel.current = analyze(request, (result) => {
      setBusy(false);
      if (result.type !== "review") {
        if (request.type === "summaryFile") setOrigin("manual");
        setError(
          result.type === "invalidSummary"
            ? "Couldn’t read this summary. Use a valid QuantumLens v1 file up to 4 KB."
            : "Local review unavailable. Retry or open the offline edition in a browser with workers enabled.",
        );
        return;
      }
      setSummary(result.summary);
      setReview(result.assessment);
    });
  }
  function open(file: File) {
    reset();
    setSummary(blank);
    setOrigin("manual");
    if (!file.name.toLowerCase().endsWith(".qlens.json")) {
      setError(
        "Couldn’t read this file. Only open a QuantumLens .qlens.json summary. Never select a wallet backup.",
      );
      return;
    }
    run({ type: "summaryFile", content: file.slice() }, "imported");
  }
  return (
    <div className="landing tool-page wallet-page" id="wallet-top">
      <button type="button" className="skip-link" onClick={() => go("wallet-answers")}>
        Skip to questions
      </button>
      <ToolHeader back={back} returning={returning} standalone={standalone}>
        <button type="button" onClick={() => go("wallet-answers")}>
          Pool check
        </button>
        <button type="button" onClick={() => go("wallet-import")}>
          Import summary
        </button>
        <button type="button" onClick={readiness}>
          Wallet readiness
        </button>
      </ToolHeader>
      <main className="home-width">
        <section className="home-hero" aria-labelledby="wallet-title">
          <div className="hero-message">
            <div className="pc-name">
              <LockKeyhole size={17} />
              Local only <i /> Zcash mainnet
            </div>
            <h1 className="ts-title" tabIndex={-1} id="wallet-title">
              Wallet <br />
              <span>analysis.</span>
            </h1>
            <p>
              See what your Zcash balances can reveal. Choose where your wallet shows funds, without
              entering amounts or connecting it.
            </p>
            <div className="hero-actions">
              <Button
                className="ts-button"
                size="lg"
                disabled={!ready}
                onClick={() => go("wallet-answers")}
              >
                Start review <ArrowDown size={18} />
              </Button>
              <Button
                className="example-link"
                variant="link"
                disabled={!ready}
                onClick={() => {
                  setSummary(example);
                  run({ type: "poolReview", summary: example }, "example");
                }}
              >
                <CirclePlay size={20} />
                Try an example
              </Button>
            </div>
          </div>
          <HeroArt model="wallet">
            <StillWallet />
          </HeroArt>
        </section>
        <section
          className="wallet-section wallet-columns"
          id="wallet-answers"
          aria-labelledby="wallet-check-title"
          tabIndex={-1}
        >
          <div>
            <h2 id="wallet-check-title">Where is your ZEC?</h2>
            <p>
              Open your wallet’s balance breakdown. Each shielded pool holds a different part of
              your balance. Choose Yes if you see funds there and No if the balance is zero.
            </p>
            <p>
              If your wallet only shows a combined total, leave individual pools on <b>Unsure</b>.
              An address can’t tell you where your funds are.
            </p>
            <Button variant="link" className="home-text-link" onClick={() => go("wallet-import")}>
              Use a summary file <ArrowDown size={16} />
            </Button>
          </div>
          <div className="wallet-questions">
            <div className="wallet-question-head">
              <h3>
                <Wallet size={19} />
                {sourceLabels[origin]}
              </h3>
              <Button variant="ghost" size="sm" onClick={clear}>
                <RotateCcw size={15} />
                Reset
              </Button>
            </div>
            <Answer
              title="Sync complete"
              note="Has your wallet caught up?"
              value={summary.syncComplete}
              choose={(value) => edit({ ...summary, syncComplete: value })}
            />
            {(Object.keys(names) as WalletPool[]).map((pool) => (
              <Answer
                key={pool}
                title={names[pool]}
                note={poolNotes[pool]}
                value={summary.pools[pool]}
                choose={(value) => edit({ ...summary, pools: { ...summary.pools, [pool]: value } })}
              />
            ))}
            <Button
              className="ts-button"
              size="lg"
              disabled={!ready || busy}
              onClick={() => run({ type: "poolReview", summary }, origin)}
            >
              {busy ? "Reviewing…" : "Review answers"} <ArrowRight size={17} />
            </Button>
            {review && (
              <Button variant="link" className="home-text-link" onClick={() => go("wallet-report")}>
                View current report <ArrowDown size={15} />
              </Button>
            )}
            {error && (
              <p role="alert" id="wallet-error" tabIndex={-1}>
                {error}
              </p>
            )}
          </div>
        </section>
        {review && <WalletReport review={review} origin={origin} clear={clear} />}
        <section
          className="wallet-section wallet-columns"
          id="wallet-import"
          tabIndex={-1}
          aria-labelledby="import-title"
        >
          <div>
            <h2 id="import-title">Have a summary?</h2>
            <p>
              A compatible app can create a small QuantumLens file with just sync status and pool
              answers. This format is experimental. You can always answer the questions by hand.
            </p>
          </div>
          <div className="summary-input">
            <h3>QuantumLens v1</h3>
            <p>
              Only choose a <b>.qlens.json</b> file up to 4 KB. Never select a wallet backup,
              recovery phrase, private key or viewing key.
            </p>
            <div className="summary-actions">
              <Button asChild size="lg" className="ts-button">
                <label>
                  <FileUp size={17} />
                  Open summary file
                  <input
                    type="file"
                    className="sr-only"
                    autoComplete="off"
                    accept=".qlens.json"
                    disabled={!ready}
                    onChange={(ev) => {
                      const file = ev.currentTarget.files?.[0];
                      ev.currentTarget.value = "";
                      if (file) open(file);
                    }}
                  />
                </label>
              </Button>
              <Button asChild variant="link" className="home-text-link">
                <a
                  download="example.qlens.json"
                  href={`data:application/json;charset=utf-8,${encodeURIComponent(JSON.stringify(example, null, 2))}`}
                >
                  <FileDown size={16} />
                  Sample file
                </a>
              </Button>
            </div>
            <p>
              Opening a file replaces this review. A local worker checks the file and discards it.
              Leaving this tool clears the review. The original file stays on your device.
            </p>
          </div>
        </section>
        <section
          className="wallet-section wallet-columns wallet-limits"
          tabIndex={-1}
          id="wallet-scope"
        >
          <h2>Before you act.</h2>
          <div>
            <p>
              Confirm the account, sync status and payment preview in your wallet. This tool cannot
              verify a summary, check ownership or move funds. Your answers describe a moment in
              time.
            </p>
            <p>
              Explore an example transfer into Ironwood. Opening it clears this review and starts
              with fictional balances.
            </p>
            <Button variant="link" className="home-text-link" onClick={openMigration}>
              Open migration simulator <ArrowRight size={17} />
            </Button>
            <p>Rules reviewed on 28 December 2026. A later upgrade could change what’s possible.</p>
            {standalone ? (
              <p>
                References include ZIP 219 for Sapling, ZIP 2006 for Orchard, ZIP 259 for Sprout and
                ZIP 280 for NU8.
              </p>
            ) : (
              <div className="wallet-refs">
                {(
                  [
                    ["Sapling", 219],
                    ["Orchard", 2006],
                    ["Sprout", 259],
                    ["NU8", 280],
                  ] as const
                ).map(([title, num]) => (
                  <a
                    key={title}
                    href={`https://zips.z.cash/zip-${String(num).padStart(4, "0")}`}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    {title}
                    <ArrowUpRight size={15} />
                  </a>
                ))}
                <small>These links open the Zcash specifications on an external site.</small>
              </div>
            )}
          </div>
        </section>
      </main>
      <footer className="home-footer home-width">
        <Brand />
        <span>Privacy Matters.</span>
        <button type="button" onClick={() => go("wallet-title")}>
          Back to top <ArrowUp size={16} />
        </button>
      </footer>
    </div>
  );
}
