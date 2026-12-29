"use client";

import type { MigrationInput, MigrationResult } from "@quantumlens/core";
import {
  ArrowDown,
  ArrowRight,
  ArrowUp,
  ChevronDown,
  Eye,
  LockKeyhole,
  RotateCcw,
  ShieldCheck,
} from "lucide-react";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { analyze } from "@/lib/analysis";
import { Brand } from "./brand";
import { MigrationArt } from "./migration-art";
import { ToolHeader } from "./tool-header";
import { Button } from "./ui/button";
import { Input, NativeSelect } from "./ui/input";

const example: MigrationInput = {
  source: "sapling",
  sourceBalance: "1.00",
  ironwoodBalance: "1.50",
  amount: "1.00",
  logicalActions: 4,
};
const pools = { sapling: "Sapling", orchard: "Orchard", ironwood: "Ironwood" };
const labels = {
  sourceBalance: "Source balance",
  ironwoodBalance: "Ironwood balance",
  amount: "Amount to move",
};
type AmountField = keyof typeof labels;
type Simulation = Extract<MigrationResult, { kind: "simulated" }>;
type Reason = Extract<MigrationResult, { kind: "invalid" }>["reason"] | "engine";
const errors: Record<Reason, { field?: AmountField; message: string }> = {
  sourceBalance: {
    field: "sourceBalance",
    message: "Enter a source balance above zero with up to 8 decimal places.",
  },
  ironwoodBalance: {
    field: "ironwoodBalance",
    message: "Enter an Ironwood balance of zero or more with up to 8 decimal places.",
  },
  amount: {
    field: "amount",
    message: "Enter an amount above zero with up to 8 decimal places.",
  },
  overBalance: {
    field: "amount",
    message: "The amount to move can’t exceed the source balance.",
  },
  fee: { field: "amount", message: "The amount to move must be greater than the example fee." },
  supply: {
    field: "ironwoodBalance",
    message: "The two balances together can’t exceed 21,000,000 ZEC. Reduce either balance.",
  },
  input: { message: "Check the source pool and action count, or reset the example." },
  engine: {
    message: "The local simulator couldn’t start. Try again in a browser with workers enabled.",
  },
};
type Preview =
  | { kind: "starting" | "editing" | "pending" }
  | { kind: "error"; reason: Reason; manual: boolean }
  | { kind: "ready"; result: Simulation; manual: boolean };

function go(id: string) {
  const target = document.getElementById(id);
  target?.focus({ preventScroll: true });
  target?.scrollIntoView({ block: target instanceof HTMLInputElement ? "center" : "start" });
}

function AmountInput({
  field,
  value,
  invalid,
  edit,
}: {
  field: AmountField;
  value: string;
  invalid: boolean;
  edit: (patch: Partial<MigrationInput>) => void;
}) {
  const id = `migration-${field}`;
  const hint = invalid ? "migration-error" : field === "amount" ? "migration-cost" : undefined;
  return (
    <div data-long={value.length > 6}>
      <label htmlFor={id}>{labels[field]}</label>
      <div className="migration-input">
        <Input
          id={id}
          className="pr-13 tabular-nums"
          autoComplete="off"
          spellCheck={false}
          inputMode="decimal"
          placeholder="0.00"
          value={value}
          aria-invalid={invalid}
          aria-describedby={hint ? `${id}-unit ${hint}` : `${id}-unit`}
          onChange={(event) => edit({ [field]: event.target.value })}
        />
        <span id={`${id}-unit`}>ZEC</span>
      </div>
    </div>
  );
}

function Comparison({ result }: { result: Simulation }) {
  const { before, after, source, destination, amount, credited, fee, logicalActions } = result;
  const long = [before.source, before.ironwood, after.source, after.ironwood].some(
    (value) => value.length > 9,
  );
  return (
    <div data-testid="migration-result" className="migration-numbers">
      <table data-long={long}>
        <caption className="sr-only">
          Fictional balances before and after the migration, in ZEC
        </caption>
        <thead>
          <tr>
            <th scope="col">Pool</th>
            <th scope="col">
              Before <span>(ZEC)</span>
            </th>
            <th scope="col">
              After <span>(ZEC)</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {(["source", "ironwood"] as const).map((key) => (
            <tr key={key}>
              <th scope="row">{pools[key === "source" ? source : destination]}</th>
              <td>
                <span aria-hidden="true">Before (ZEC)</span>
                {before[key]}
              </td>
              <td>
                <span aria-hidden="true">After (ZEC)</span>
                <strong data-testid={`migration-${key}-after`}>{after[key]}</strong>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <dl>
        <div>
          <dt>Would leave {pools[source]}</dt>
          <dd>{amount} ZEC</dd>
        </div>
        <div>
          <dt>Example fee for {logicalActions} actions</dt>
          <dd>
            <span data-testid="migration-fee">{fee}</span> ZEC
          </dd>
        </div>
        <div className="migration-credit">
          <dt>Would reach Ironwood</dt>
          <dd>
            <span data-testid="migration-credit">{credited}</span> ZEC
          </dd>
        </div>
      </dl>
      <div className="migration-next flex flex-wrap items-center justify-between gap-x-3">
        <Button variant="link" onClick={() => go("migration-visibility")}>
          <Eye size={17} /> See privacy details
        </Button>
        <Button variant="link" onClick={() => go("migration-editor")}>
          Edit example <ArrowUp size={16} />
        </Button>
      </div>
    </div>
  );
}

function Visibility({ result }: { result?: Simulation }) {
  const levels = { hidden: "Hidden", public: "Public", inferable: "Inferable" };
  return (
    <section
      className="migration-section"
      id="migration-visibility"
      tabIndex={-1}
      aria-labelledby="migration-public"
    >
      <h2 id="migration-public">What would be visible?</h2>
      <div>
        {result && (
          <dl className="migration-disclosure">
            {(
              [
                ["sender", "Sender address"],
                ["recipient", "Recipient address"],
                ["amount", "Amount received"],
                ["fee", "Fee"],
              ] as const
            ).map(([key, title]) => (
              <div key={key}>
                <dt>{title}</dt>
                <dd data-level={result.visibility[key]}>{levels[result.visibility[key]]}</dd>
              </div>
            ))}
          </dl>
        )}
        <p id="migration-impact">
          The blockchain shows the fee and the change in each pool’s total. In a single move like
          this, anyone could work out how much reached Ironwood. That’s what “inferable” means.
        </p>
        <p>
          The blockchain doesn’t list either address or the wallet’s balances. Timing and other
          public clues can still connect transactions.
        </p>
        {result?.after.source === "0.00" && (
          <p>
            This example uses the full {pools[result.source]} balance. Someone who knew that could
            infer the starting balance of {result.before.source} ZEC.
          </p>
        )}
        <Button
          className="pc-link"
          variant="link"
          onClick={() => go(result ? "migration-result-title" : "migration-editor")}
        >
          <ArrowUp size={16} /> {result ? "Review balances" : "Edit example"}
        </Button>
      </div>
    </section>
  );
}

export function Migration({
  standalone,
  returning,
  back,
}: {
  standalone: boolean;
  returning: boolean;
  back: () => void;
}) {
  const [scenario, setScenario] = useState(example);
  const [preview, setPreview] = useState<Preview>({ kind: "starting" });
  const cancel = useRef<() => void>(undefined);

  const run = useCallback((draft: MigrationInput, manual: boolean) => {
    cancel.current?.();
    setPreview({ kind: "pending" });
    const scenario = {
      ...draft,
      sourceBalance: draft.sourceBalance.replace(",", "."),
      ironwoodBalance: draft.ironwoodBalance.replace(",", "."),
      amount: draft.amount.replace(",", "."),
    };
    cancel.current = analyze({ type: "migration", scenario }, (response) => {
      if (response.type !== "migration") {
        const reason = response.type === "error" ? response.reason : "engine";
        setPreview({ kind: "error", reason, manual });
      } else if (response.result.kind === "invalid") {
        setPreview({ kind: "error", reason: response.result.reason, manual });
      } else {
        setPreview({ kind: "ready", result: response.result, manual });
      }
    });
  }, []);

  useEffect(() => {
    run(example, false);
    function forget() {
      cancel.current?.();
      setScenario(example);
      setPreview({ kind: "editing" });
    }
    window.addEventListener("pagehide", forget);
    return () => {
      window.removeEventListener("pagehide", forget);
      cancel.current?.();
    };
  }, [run]);

  // Finish focus transfer before the next edit, including on slow worker replies.
  useLayoutEffect(() => {
    if (preview.kind === "ready" && preview.manual) go("migration-result-title");
    if (preview.kind === "error" && preview.manual) {
      const { field } = errors[preview.reason];
      go(field ? `migration-${field}` : "migration-error");
    }
  }, [preview]);

  function edit(patch: Partial<MigrationInput>) {
    cancel.current?.();
    setPreview({ kind: "editing" });
    setScenario({ ...scenario, ...patch });
  }
  const error = preview.kind === "error" ? errors[preview.reason] : undefined;
  const result = preview.kind === "ready" ? preview.result : undefined;
  const starting = preview.kind === "starting";
  const busy = starting || preview.kind === "pending";
  function amountField(field: AmountField) {
    return (
      <AmountInput
        field={field}
        value={scenario[field]}
        edit={edit}
        invalid={error?.field === field}
      />
    );
  }
  return (
    <div className="landing tool-page migration-page">
      <button type="button" className="skip-link" onClick={() => go("migration-editor")}>
        Skip to example
      </button>
      <ToolHeader back={back} returning={returning} standalone={standalone}>
        <button type="button" onClick={() => go("migration-editor")}>
          Example
        </button>
        <button type="button" onClick={() => go("migration-visibility")}>
          Visibility
        </button>
        <button type="button" onClick={() => go("migration-model")}>
          Assumptions
        </button>
      </ToolHeader>
      <main className="home-width">
        <section className="home-hero" aria-labelledby="migration-title">
          <div className="hero-message">
            <div className="pc-name">
              <LockKeyhole size={17} /> Local only <i /> Fictional balances
            </div>
            <h1 className="ts-title" tabIndex={-1} id="migration-title">
              Migration <br />
              <span>simulator.</span>
            </h1>
            <p>
              Preview a move from Sapling or Orchard to Ironwood within one wallet. See what would
              arrive after the fee. No wallet connects and no ZEC moves.
            </p>
            <div className="hero-actions">
              <Button size="lg" className="ts-button" onClick={() => go("migration-editor")}>
                Try the example <ArrowDown size={18} />
              </Button>
              <Button
                variant="link"
                className="example-link"
                onClick={() => go("migration-visibility")}
              >
                <Eye size={19} /> What’s visible?
              </Button>
            </div>
          </div>
          <MigrationArt />
        </section>
        <div className="migration-section migration-workspace">
          <form
            className="migration-editor"
            id="migration-editor"
            tabIndex={-1}
            aria-labelledby="migration-editor-title"
            aria-describedby="migration-editor-hint"
            autoComplete="off"
            onSubmit={(event) => {
              event.preventDefault();
              if (!busy) run(scenario, true);
            }}
          >
            <h2 id="migration-editor-title">Example wallet</h2>
            <p id="migration-editor-hint">
              Try different balances in two shielded pools. Use fictional amounts only. This page
              won’t save them.
            </p>
            <fieldset className="migration-fields" disabled={starting}>
              <div>
                <label htmlFor="migration-source">Source pool</label>
                <div className="migration-input">
                  <NativeSelect
                    id="migration-source"
                    className="appearance-none pr-[35px]"
                    autoComplete="off"
                    value={scenario.source}
                    onChange={(event) =>
                      edit({ source: event.target.value as MigrationInput["source"] })
                    }
                  >
                    <option value="sapling">Sapling</option>
                    <option value="orchard">Orchard</option>
                  </NativeSelect>
                  <ChevronDown size={17} />
                </div>
              </div>
              <div>
                <span>Destination</span>
                <div className="migration-destination">
                  <ArrowRight size={17} />
                  <ShieldCheck size={18} /> Ironwood
                </div>
              </div>
              {amountField("sourceBalance")}
              {amountField("ironwoodBalance")}
              {amountField("amount")}
              <div>
                <label htmlFor="migration-actions">
                  Fee setting <span className="sr-only">(Logical actions)</span>
                </label>
                <div className="migration-input">
                  <NativeSelect
                    id="migration-actions"
                    className="appearance-none pr-[35px] tabular-nums"
                    autoComplete="off"
                    value={scenario.logicalActions}
                    aria-describedby="migration-cost"
                    onChange={(event) =>
                      edit({
                        logicalActions: Number(
                          event.target.value,
                        ) as MigrationInput["logicalActions"],
                      })
                    }
                  >
                    {[4, 6, 8].map((n) => (
                      <option key={n} value={n}>
                        {n} actions
                      </option>
                    ))}
                  </NativeSelect>
                  <ChevronDown size={17} />
                </div>
              </div>
            </fieldset>
            <p id="migration-cost">
              The amount includes the fee. Each action is a unit of work that costs 0.00001 ZEC in
              this example.
            </p>
            {error && (
              <p id="migration-error" role="alert" tabIndex={-1}>
                {error.message}
              </p>
            )}
            <Button type="submit" size="lg" className="ts-button" disabled={busy}>
              Simulate migration <ArrowRight size={17} />
            </Button>
            <Button
              className="migration-reset"
              variant="ghost"
              size="sm"
              disabled={starting}
              onClick={() => {
                setScenario(example);
                run(example, false);
              }}
            >
              <RotateCcw size={15} /> Reset example
            </Button>
          </form>
          <section
            aria-labelledby="migration-result-title"
            className="migration-summary"
            aria-busy={busy}
          >
            <h2
              id="migration-result-title"
              className="focus:outline-2 focus:outline-offset-4 focus:outline-ring"
              tabIndex={-1}
              aria-describedby={result ? "migration-impact" : undefined}
            >
              Before and after.
            </h2>
            {result ? (
              <Comparison result={result} />
            ) : error ? (
              <p>Balances and fees are unavailable until the example runs successfully.</p>
            ) : (
              <p role="status">
                {busy
                  ? "Calculating locally…"
                  : "The example has changed. Select “Simulate migration” to update the balances and fee."}
              </p>
            )}
          </section>
        </div>
        <Visibility result={result} />
        <section
          className="migration-section"
          id="migration-model"
          tabIndex={-1}
          aria-labelledby="migration-assumptions"
        >
          <h2 id="migration-assumptions">What the model assumes.</h2>
          <div>
            <h3>One wallet, two shielded pools</h3>
            <p>
              A shielded pool is a part of Zcash where addresses stay private. This example models a
              move between two pools in the same wallet on Zcash mainnet after NU8. Any change stays
              in the source pool. For Orchard, the model assumes change returns to the same
              receiver. It can’t verify that.
            </p>
            <h3>How the example fee works</h3>
            <p>
              ZIP 317 counts the work in a transaction in units called logical actions. This example
              uses 1,000 zats (0.00001 ZEC) per action. A wallet may use a different number of
              actions or charge a different fee.
            </p>
            <p>The simulator creates, signs and sends no transactions.</p>
          </div>
        </section>
      </main>
      <footer className="home-footer home-width">
        <Brand />
        <span>Privacy Matters.</span>
        <button type="button" onClick={() => go("migration-title")}>
          Back to top <ArrowUp size={16} />
        </button>
      </footer>
    </div>
  );
}
