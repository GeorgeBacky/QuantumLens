"use client";

import type { Visibility } from "@quantumlens/core";
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  BookOpen,
  Check,
  RotateCcw,
  Wallet,
  X,
} from "lucide-react";
import { useState } from "react";
import { examples } from "@/generated/examples";
import { endpoints } from "@/lib/session";
import { Brand } from "./brand";
import { EndpointIcon, PaymentFlow } from "./flow";
import { explanation, explanations, reportRows, Status, verdict } from "./report";
import { ToolHeader } from "./tool-header";
import { Button } from "./ui/button";

type Lesson = keyof typeof examples;
type Example = (typeof examples)[Lesson];
type Mode = Example["from"] | Example["to"];
const routes = {
  transparent: { transparent: "publicPayment", shielded: "shielding" },
  shielded: { transparent: "transparent", shielded: "shielded" },
} as const;
const answers = [
  ["public", "Anyone can read the amount directly."],
  ["hidden", "The blockchain doesn’t show enough to tell."],
  ["inferable", "Someone can calculate it from other public details."],
] as const;

function jump(id: string) {
  const section = document.getElementById(id);
  section?.focus({ preventScroll: true });
  section?.scrollIntoView({ block: "start" });
}

function TypeChoice({
  label,
  value,
  change,
}: {
  label: string;
  value: Mode;
  change: (type: Mode) => void;
}) {
  return (
    <fieldset>
      <legend>{label}</legend>
      <div>
        {(["transparent", "shielded"] as const).map((type) => (
          <label key={type} data-endpoint={type}>
            <input
              className="sr-only"
              type="radio"
              name={label}
              value={type}
              checked={value === type}
              onChange={() => change(type)}
            />
            <EndpointIcon type={type} size={18} />
            {endpoints[type].label}
          </label>
        ))}
      </div>
    </fieldset>
  );
}

function QuickCheck({ report }: { report: Example }) {
  const [choice, setChoice] = useState<Visibility>();
  const correct = report.visibility.amount;
  return (
    <section id="guide-check" tabIndex={-1} aria-labelledby="check-heading">
      <div className="home-width guide-columns">
        <div className="home-copy">
          <h2 id="check-heading">Can someone tell how much you sent?</h2>
          <p>
            In this example, you send {report.amount} ZEC from a{" "}
            {endpoints[report.from].label.toLowerCase()} address to a{" "}
            {endpoints[report.to].label.toLowerCase()} address. Pick the label that describes the
            amount.
          </p>
        </div>
        <div className="guide-quiz">
          {answers.map(([value, definition]) => (
            <button
              key={value}
              type="button"
              aria-pressed={choice === value}
              onClick={() => setChoice(value)}
            >
              <Status value={value} />
              <span>{definition}</span>
              {choice === value &&
                (value === correct ? (
                  <Check size={18} aria-hidden="true" />
                ) : (
                  <X size={18} aria-hidden="true" />
                ))}
            </button>
          ))}
          <p role="status" data-correct={choice === correct}>
            {choice && (
              <>
                <strong>{choice === correct ? "That’s right." : "Try again."}</strong>{" "}
                {explanations.amount[correct]}
              </>
            )}
          </p>
        </div>
      </div>
    </section>
  );
}

export function Guide({
  standalone,
  returning,
  back,
  lesson,
  select,
  openExample,
}: {
  standalone: boolean;
  returning: boolean;
  back: () => void;
  lesson: Lesson;
  select: (lesson: Lesson) => void;
  openExample?: () => void;
}) {
  const report = examples[lesson];
  const { from, to, visibility } = report;
  return (
    <div id="guide-top" tabIndex={-1} className="landing tool-page guide-page">
      <button className="skip-link" type="button" onClick={() => jump("guide-main")}>
        Skip to content
      </button>
      <ToolHeader standalone={standalone} returning={returning} back={back}>
        <button type="button" onClick={() => jump("guide-example")}>
          Example
        </button>
        <button type="button" onClick={() => jump("guide-report")}>
          Read the report
        </button>
        <button type="button" onClick={() => jump("guide-check")}>
          Quick check
        </button>
      </ToolHeader>
      <main id="guide-main" tabIndex={-1}>
        <section className="home-width home-hero" aria-labelledby="guide-title">
          <div className="hero-message">
            <div className="pc-name">
              <BookOpen size={18} /> How it works
            </div>
            <h1 className="ts-title" id="guide-title" tabIndex={-1}>
              Read your <br />
              <span>report.</span>
            </h1>
            <p>
              Change either address type to see what the blockchain reveals about this{" "}
              {report.amount} ZEC example.
            </p>
          </div>
          <div className="guide-example" id="guide-example" tabIndex={-1}>
            <PaymentFlow report={report} />
            <div className="guide-choices">
              <TypeChoice
                label="Send from"
                value={from}
                change={(type) => select(routes[type][to])}
              />
              <TypeChoice
                label="Send to"
                value={to}
                change={(type) => select(routes[from][type])}
              />
            </div>
            <div className="guide-live" aria-live="polite" aria-atomic="true">
              <Status value={visibility.amount} />
              <span>
                {visibility.amount === "inferable"
                  ? "The amount can be calculated."
                  : visibility.amount === "public"
                    ? "Anyone can read the amount."
                    : "The amount stays hidden in this pool."}
              </span>
            </div>
          </div>
          <div className="hero-actions">
            <Button size="lg" className="ts-button" onClick={() => jump("guide-report")}>
              Read the report <ArrowDown size={18} />
            </Button>
            <button type="button" className="example-link" onClick={() => jump("guide-check")}>
              Test yourself
            </button>
          </div>
        </section>

        <section
          className="home-width guide-columns"
          id="guide-report"
          tabIndex={-1}
          aria-labelledby="guide-verdict"
        >
          <div className="home-copy">
            <div className="guide-route">
              <span data-endpoint={from}>{endpoints[from].label}</span>
              <ArrowRight size={17} aria-label="to" />
              <span data-endpoint={to}>{endpoints[to].label}</span>
            </div>
            <h2 id="guide-verdict">{verdict(report)}.</h2>
            <p>{explanation(report)}</p>
            <button className="pc-link" type="button" onClick={() => jump("guide-example")}>
              <RotateCcw size={17} />
              Change the example
            </button>
          </div>
          <dl className="guide-rows">
            {reportRows.map(({ id, Icon, label }) => {
              const value = visibility[id];
              const text: Partial<Record<Visibility, string>> = explanations[id];
              return (
                <div key={id}>
                  <dt>
                    <Icon size={20} />
                    {label}
                    <Status value={value} />
                  </dt>
                  <dd>{text[value]}</dd>
                </div>
              );
            })}
          </dl>
        </section>
        <QuickCheck key={lesson} report={report} />
        <section className="home-width guide-columns guide-next" aria-labelledby="guide-next-title">
          <div className="home-copy">
            <h2 id="guide-next-title">Try your own payment.</h2>
            <p>
              Choose the sending and receiving address types, enter an optional amount, then select
              “Simulate transaction”. No wallet connection or funds are needed.
            </p>
            <Button size="lg" className="ts-button" onClick={openExample ?? back}>
              {openExample ? (
                <>
                  Open this example <ArrowRight size={18} />
                </>
              ) : (
                <>
                  <ArrowLeft size={18} /> Back to simulator
                </>
              )}
            </Button>
          </div>
          <div className="guide-notes">
            <h3>
              <Wallet size={23} /> What to check in your wallet
            </h3>
            <p>
              The examples assume one recipient, no other public outputs and no transfers between
              shielded pools. Switching pools can reveal the amount. Fees and timing remain visible.
            </p>
            <p>
              If you see “PQ transparent”, the payment is still public. Post-quantum signatures
              change how spending is authorized.
            </p>
            <p>
              Use “Inspect address” in the simulator to see which payment types the recipient
              accepts. Check the type your wallet selects before you send.
            </p>
          </div>
        </section>
      </main>
      <footer className="home-width home-footer">
        <Brand />
        <span>Privacy Matters.</span>
        <button type="button" onClick={() => jump("guide-top")}>
          Back to top <ArrowUp size={16} />
        </button>
      </footer>
    </div>
  );
}
