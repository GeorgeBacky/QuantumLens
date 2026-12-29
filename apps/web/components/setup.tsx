import type { Endpoint } from "@quantumlens/core";
import {
  ArrowDownUp,
  ArrowRight,
  Check,
  ChevronDown,
  LockKeyhole,
  RotateCcw,
  ScanLine,
  SlidersHorizontal,
  Undo2,
} from "lucide-react";
import { Select } from "radix-ui";
import { type ReactNode, type Ref, useEffect, useImperativeHandle, useRef, useState } from "react";
import { analyze } from "@/lib/analysis";
import { choices, type Draft, endpoints, hasChanges, useSession } from "@/lib/session";
import { Coin, EndpointIcon } from "./flow";
import { Button } from "./ui/button";
import { Input } from "./ui/input";

function Picker({
  field,
  label,
  value,
  onChange,
  action,
}: {
  field: keyof PreviewRoute;
  action?: ReactNode;
  label: string;
  value: Endpoint;
  onChange: (e: Endpoint) => void;
}) {
  const changed = useSession((state) => state.report[field] !== value);
  return (
    <div className="field">
      <div className="label">
        {label}
        {changed && <span className="change-note">Edited</span>}
        {action}
      </div>
      <Select.Root value={value} onValueChange={(item) => onChange(item as Endpoint)}>
        <Select.Trigger
          id={`send-${field}`}
          className="control select"
          aria-label={label}
          aria-describedby={`send-${field}-value`}
          data-endpoint={value}
        >
          <span className="type-icon">
            <EndpointIcon type={value} size={21} />
          </span>
          <span className="selection" id={`send-${field}-value`}>
            <Select.Value>{endpoints[value].label}</Select.Value>
            <small>{value === "shielded" ? "Hidden address" : "Public address"}</small>
          </span>
          <Select.Icon className="ml-auto">
            <ChevronDown size={18} />
          </Select.Icon>
        </Select.Trigger>
        <Select.Portal>
          <Select.Content
            className="select-popup"
            position="popper"
            sideOffset={6}
            collisionPadding={14}
            onCloseAutoFocus={(event) => {
              // Radix restores focus after the popup unmounts. A quick edit
              // can already be in progress when that callback arrives.
              if (document.activeElement?.id === "amount") event.preventDefault();
            }}
          >
            <Select.Viewport>
              {choices.map((type) => (
                <Select.Item key={type} value={type} data-endpoint={type} className="select-option">
                  <EndpointIcon type={type} />
                  <div>
                    <Select.ItemText>{endpoints[type].label}</Select.ItemText>
                    <small>{endpoints[type].hint}</small>
                  </div>
                  <Select.ItemIndicator className="ml-auto">
                    <Check size={17} />
                  </Select.ItemIndicator>
                </Select.Item>
              ))}
            </Select.Viewport>
          </Select.Content>
        </Select.Portal>
      </Select.Root>
    </div>
  );
}

export type PreviewRoute = Pick<Draft, "from" | "to">;
export type Preview = {
  simulate: (route: PreviewRoute) => void;
  change: (field: keyof PreviewRoute, type: Endpoint) => void;
};
export function Setup({
  ref,
  preview,
  inspect,
  reset,
  undo,
  onResult,
}: {
  ref: Ref<HTMLElement>;
  preview: Ref<Preview>;
  inspect: () => void;
  reset: () => void;
  undo: () => void;
  onResult: () => void;
}) {
  const { draft, edit, commit } = useSession();
  const changed = useSession(hasChanges);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState<"amount" | "engine" | null>(null);
  const [busy, setBusy] = useState(false);
  const cancel = useRef<() => void>(undefined);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    // A value entered before hydration would never reach the in-memory draft.
    setReady(true);
    return () => cancel.current?.();
  }, []);
  useEffect(() => {
    // The disabled fieldset must be enabled again before focus can return.
    if (!busy && error === "amount") input.current?.focus();
  }, [busy, error]);

  function submit(route?: PreviewRoute) {
    if (busy) return;
    if (route) edit(route);
    setError(null);
    setBusy(true);
    cancel.current = analyze(
      {
        type: "simulate",
        scenario: { ...draft, ...route, amount: draft.amount.trim().replace(",", ".") },
      },
      (result) => {
        setBusy(false);
        if (result.type === "simulation") {
          commit(result.report);
          onResult();
        } else if (result.type === "error") {
          setError(result.reason);
        }
      },
    );
  }
  useImperativeHandle(preview, () => ({
    simulate: submit,
    change(field, type) {
      // An earlier run must not replace the new draft if its response arrives late.
      cancel.current?.();
      setBusy(false);
      setError(null);
      edit({ [field]: type });
      requestAnimationFrame(() => {
        const control = document.getElementById(`send-${field}`);
        if (window.innerWidth <= 820)
          control?.closest("section")?.scrollIntoView({ block: "start", behavior: "instant" });
        control?.focus();
      });
    },
  }));

  return (
    <section tabIndex={-1} ref={ref} className="panel setup" aria-labelledby="setup-title">
      <div className="panel-top">
        <h2 id="setup-title">
          <SlidersHorizontal />
          Payment setup
        </h2>
        <Button
          variant="ghost"
          size="sm"
          className="reset"
          onClick={changed ? undo : reset}
          title={changed ? "Return to the last report" : "Restore the original example"}
        >
          {changed ? <Undo2 size={15} /> : <RotateCcw size={15} />}
          {changed ? "Undo" : "Reset"}
        </Button>
      </div>
      <fieldset className="setup-body" disabled={!ready || busy}>
        <div className="routes">
          <Picker
            field="from"
            label="Send from"
            value={draft.from}
            onChange={(from) => edit({ from })}
            action={
              <Button
                variant="ghost"
                size="sm"
                className="swap"
                aria-label="Swap source and destination"
                onClick={() => edit({ from: draft.to, to: draft.from })}
              >
                <ArrowDownUp size={15} />
                Swap
              </Button>
            }
          />
          <Picker
            field="to"
            label="Send to"
            value={draft.to}
            onChange={(to) => edit({ to })}
            action={
              <Button
                variant="link"
                size="sm"
                id="setup-inspector"
                className="inspect-link"
                onClick={inspect}
              >
                <ScanLine size={15} /> Inspect address
              </Button>
            }
          />
        </div>
        <div className="field">
          <label htmlFor="amount" className="label">
            Amount <span>(optional)</span>
          </label>
          <div className="control currency" data-invalid={error === "amount"}>
            <Input
              ref={input}
              id="amount"
              className="h-[50px] flex-1 border-0 bg-transparent p-0 text-lg font-[520] tracking-[-0.015em] tabular-nums focus-visible:text-link focus-visible:outline-none"
              placeholder="0.00"
              inputMode="decimal"
              autoComplete="off"
              spellCheck={false}
              aria-invalid={error === "amount"}
              aria-describedby={error === "amount" ? "amount-unit amount-error" : "amount-unit"}
              value={draft.amount}
              onChange={(event) => {
                edit({ amount: event.target.value });
                setError(null);
              }}
              onKeyDown={(event) => {
                if (event.key === "Enter") submit();
              }}
            />
            <span id="amount-unit" className="flex items-center gap-2">
              <Coin size={19} />
              ZEC
            </span>
          </div>
          {error === "amount" && (
            <p id="amount-error" role="alert">
              Enter a positive amount up to 21,000,000 ZEC with at most 8 decimal places, or leave
              it blank.
            </p>
          )}
        </div>
        <div className="run">
          <Button size="lg" className="w-full" onClick={() => submit()} disabled={busy}>
            {busy ? "Simulating…" : "Simulate transaction"} <ArrowRight size={19} />
          </Button>
          {error === "engine" ? (
            <p role="alert">
              This browser couldn’t run the simulation. Check that it supports WebAssembly and
              workers, then try again.
            </p>
          ) : (
            <p className="safety">
              <LockKeyhole size={14} />
              Runs on this device. No funds move.
            </p>
          )}
        </div>
      </fieldset>
    </section>
  );
}
