"use client";

import type { Assessment, Endpoint, Pool, Proposal } from "@quantumlens/core";
import {
  ArrowDown,
  ArrowRight,
  ArrowUpRight,
  Columns2,
  Eye,
  GitCompareArrows,
  Plus,
  RotateCcw,
  X,
} from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import { analyze } from "@/lib/analysis";
import { useHydrated } from "@/lib/use-hydrated";
import { Button } from "./ui/button";
import { NativeSelect } from "./ui/input";

const pools: Record<Pool, string> = {
  unknown: "I don’t know",
  shielded: "Shielded · pool unknown",
  ironwood: "Ironwood",
  sapling: "Sapling",
  orchard: "Orchard · legacy",
  transparent: "Transparent",
  pqTransparent: "PQ transparent",
};
const names = { inputs: "Source", recipients: "Recipient", change: "Change" };
const reason: Record<Assessment["recipients"][number]["reason"], string> = {
  samePool: "The funds stay in one shielded pool. An observer can’t read the payment amount.",
  transparentOutput:
    "The recipient’s address and amount are public. Ask if they can receive a shielded payment.",
  shielding: "The public total entering the shielded pool reveals this single payment.",
  poolTransfer:
    "The total entering the new pool reveals the amount of this single transfer. Both shielded addresses stay private.",
  incomplete:
    "Check the source, destination and change pools in your wallet. These details can affect what others learn.",
  complex:
    "Public totals may reveal more. This model can’t isolate this payment from the other inputs or outputs.",
  restricted: "Review the route in your wallet before using this example.",
};
const exposure = { public: "Public", unknown: "Unknown", inferable: "Inferable", hidden: "Hidden" };
const example: Proposal = { inputs: ["sapling"], recipients: ["ironwood"], change: [] };
const baseline: Proposal = { inputs: ["ironwood"], recipients: ["ironwood"], change: [] };
const label = (p: Proposal) =>
  p.inputs.map((v) => pools[v]).join(" + ") +
  " to " +
  p.recipients.map((v) => pools[v]).join(" + ") +
  (p.change.length ? ` · change to ${p.change.map((v) => pools[v]).join(" + ")}` : "");

function useAssessment(summary: Proposal) {
  const [state, set] = useState<{ summary: Proposal; value: Assessment | null }>();
  useEffect(
    () =>
      analyze({ type: "proposal", summary }, (r) =>
        set({ summary, value: r.type === "assessment" ? r.assessment : null }),
      ),
    [summary],
  );
  return state?.summary === summary ? state.value : undefined;
}
function ExposureValue({ value, id }: { value: keyof typeof exposure | undefined; id?: string }) {
  return (
    <span data-level={value} data-testid={id}>
      {value ? exposure[value] : "—"}
    </span>
  );
}
function Output({
  current,
  other,
  summary,
}: {
  current: Assessment;
  other?: Assessment | null;
  summary: Proposal;
}) {
  if (current.status === "restricted") {
    const orchard =
      summary.recipients.includes("orchard") ||
      (summary.change.includes("orchard") && !summary.inputs.includes("orchard"));
    return (
      <div className="lab-warning">
        <h3>This route is restricted</h3>
        <p>
          {orchard
            ? "The old Orchard pool can’t accept new deposits or payments to another person. An Orchard receiver can use Ironwood."
            : "No new funds can enter Sapling. Check for an Ironwood option in the recipient’s address or ask your wallet which alternatives it supports."}
        </p>
      </div>
    );
  }
  return (
    <>
      <h3>
        <Eye size={21} /> What others can see
      </h3>
      <table className="lab-table">
        <thead>
          <tr>
            <th scope="col">On the blockchain</th>
            <th scope="col">Current</th>
            {other && <th scope="col">Reference</th>}
          </tr>
        </thead>
        <tbody>
          <tr>
            <th scope="row">Source address{summary.inputs.length > 1 ? "es" : ""}</th>
            <td>
              <ExposureValue value={current.sender} />
            </td>
            {other && (
              <td>
                <ExposureValue value={other.sender} />
              </td>
            )}
          </tr>
          {Array.from(
            { length: Math.max(current.recipients.length, other?.recipients.length ?? 0) },
            (_, index) => index,
          ).flatMap((i) =>
            (["address", "amount"] as const).map((field) => (
              <tr key={field + i}>
                <th scope="row">
                  {field === "address" ? "Recipient" : "Amount"}
                  {current.recipients.length > 1 || (other?.recipients.length ?? 0) > 1
                    ? ` ${i + 1}`
                    : ""}
                </th>
                <td>
                  <ExposureValue value={current.recipients[i]?.[field]} id={`${field}-${i}`} />
                </td>
                {other && (
                  <td>
                    <ExposureValue value={other.recipients[i]?.[field]} />
                  </td>
                )}
              </tr>
            )),
          )}
          {Array.from(
            { length: Math.max(current.change.length, other?.change.length ?? 0) },
            (_, i) => (
              <tr key={`change${String(i)}`}>
                <th scope="row">Change {i + 1}</th>
                <td>
                  <ExposureValue value={current.change[i]} />
                </td>
                {other && (
                  <td>
                    <ExposureValue value={other.change[i]} />
                  </td>
                )}
              </tr>
            ),
          )}
          <tr>
            <th scope="row">Network fee</th>
            <td>Public</td>
            {other && <td>Public</td>}
          </tr>
        </tbody>
      </table>
      {current.change.includes("public") && (
        <p className="lab-warning">
          Change address is public. Anyone can see the amount returned there.
        </p>
      )}
      {summary.inputs.length > 1 && current.sender === "public" && (
        <p>At least one input is transparent. Other shielded source addresses stay hidden.</p>
      )}
      {current.recipients.map((p, i) => (
        <p key={String(i) + p.reason}>
          {current.recipients.length > 1 && <b>Payment {i + 1}. </b>}
          {reason[p.reason]}
        </p>
      ))}
      {current.status === "partial" && (
        <p>
          Partial result. Confirm your wallet’s actual selections and any extra steps before
          sending.
        </p>
      )}
    </>
  );
}

export function ProposalLab({
  initial = example,
  developer = false,
}: {
  initial?: Proposal;
  developer?: boolean;
}) {
  const formId = useId();
  const ready = useHydrated();
  const [summary, edit] = useState(initial);
  const [pinned, pin] = useState(baseline);
  const current = useAssessment(summary);
  const other = useAssessment(pinned);
  function update(key: keyof Proposal, values: Pool[]) {
    edit({ ...summary, [key]: values });
  }
  return (
    <section className="lab" aria-label="Payment details">
      <form className="lab-form" autoComplete="off" onSubmit={(event) => event.preventDefault()}>
        <h3>
          <GitCompareArrows size={21} /> Payment details
        </h3>
        {(Object.keys(names) as (keyof Proposal)[]).map((key) => {
          const rows = summary[key];
          const name = names[key];
          return (
            <div className="lab-group" key={key}>
              {rows.map((pool, i) => {
                const title = `${name} ${i + 1}`;
                const id = `${formId}-${key}-${i}`;
                return (
                  <div key={title}>
                    <label htmlFor={id}>
                      {title}
                      <NativeSelect
                        id={id}
                        disabled={!ready}
                        className="h-auto"
                        aria-label={title}
                        autoComplete="off"
                        value={pool}
                        onChange={(event) =>
                          update(
                            key,
                            rows.map((value, index) =>
                              i === index ? (event.target.value as Pool) : value,
                            ),
                          )
                        }
                      >
                        {Object.entries(pools).map(([v, label]) => (
                          <option key={v} value={v}>
                            {label}
                          </option>
                        ))}
                      </NativeSelect>
                    </label>
                    {rows.length > (key === "change" ? 0 : 1) && (
                      <Button
                        variant="ghost"
                        size="icon"
                        aria-label={`Remove ${title}`}
                        onClick={() =>
                          update(
                            key,
                            rows.filter((_, index) => index !== i),
                          )
                        }
                      >
                        <X size={17} />
                      </Button>
                    )}
                  </div>
                );
              })}
              {rows.length < 6 && (
                <Button variant="link" onClick={() => update(key, [...rows, "unknown"])}>
                  <Plus size={16} />
                  Add {name.toLowerCase()}
                </Button>
              )}
            </div>
          );
        })}
        <small>
          Change is money your wallet returns to you. Add it if it appears in the preview. Choose “I
          don’t know” for any missing detail.
        </small>
        <div className="lab-buttons">
          <Button
            variant="outline"
            disabled={!current || current.status === "restricted"}
            onClick={() => pin(summary)}
          >
            <Columns2 size={17} />
            Set as reference
          </Button>
          <Button
            variant="ghost"
            onClick={() => {
              edit(initial);
              pin(baseline);
            }}
          >
            <RotateCcw size={15} /> Reset
          </Button>
        </div>
      </form>
      <div className="lab-output" aria-live="polite" aria-busy={current === undefined}>
        {current ? (
          <Output current={current} other={other} summary={summary} />
        ) : (
          <p>
            {current === null
              ? "Local analysis failed. Check browser support for WebAssembly and workers."
              : "Checking on this device…"}
          </p>
        )}
        {other && current?.status !== "restricted" && (
          <div className="lab-key">
            <span>Reference</span> {label(pinned)}
          </div>
        )}
      </div>
      {developer && (
        <div className="lab-code">
          <div>
            <h3>Input</h3>
            <pre>{`assessProposal(${JSON.stringify(summary, null, 2)})`}</pre>
          </div>
          <div>
            <h3>SDK response</h3>
            <pre>{current ? JSON.stringify(current, null, 2) : "—"}</pre>
          </div>
        </div>
      )}
    </section>
  );
}

export function Compare({
  from,
  to,
  openWallet,
}: {
  from: Endpoint;
  to: Endpoint;
  openWallet: () => void;
}) {
  const [active, setActive] = useState(false);
  const block = useRef<HTMLDivElement>(null);
  function show() {
    if (active) {
      setActive(false);
      return;
    }
    setActive(true);
    requestAnimationFrame(() => {
      block.current?.focus({ preventScroll: true });
      block.current?.scrollIntoView({ block: "start", behavior: "instant" });
    });
  }
  return (
    <div className="compare" ref={block} tabIndex={-1}>
      <div className="compare-head">
        <div>
          <h2 className="ts-title">What if your wallet uses another pool?</h2>
          <p>
            Start with your payment types. Compare pools, extra recipients and change without
            entering an address.
          </p>
        </div>
        <Button variant="outline" aria-expanded={active} onClick={show}>
          {active ? "Close comparison" : "Compare payment options"}{" "}
          {active ? <ArrowDown size={17} /> : <ArrowRight size={17} />}
        </Button>
      </div>
      {active && (
        <>
          <ProposalLab initial={{ inputs: [from], recipients: [to], change: [] }} />
          <p>
            Separate example for one mainnet transaction. Changes here leave your original report
            untouched.
          </p>
        </>
      )}
      <Button variant="link" id="wallet-link" className="lab-link" onClick={openWallet}>
        Check wallet support and pool migrations <ArrowUpRight size={16} />
      </Button>
    </div>
  );
}
