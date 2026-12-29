"use client";

import type { AddressInspection, Endpoint, PaymentOption } from "@quantumlens/core";
import {
  ArrowDown,
  ArrowRight,
  ArrowUp,
  CircleAlert,
  CircleCheck,
  FlaskConical,
  LockKeyhole,
  QrCode,
  RotateCcw,
  ScanLine,
  ShieldCheck,
  Wallet,
} from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { inspectionExample } from "@/generated/inspection-example";
import { analyze } from "@/lib/analysis";
import { choices, endpoints, hasChanges, useSession } from "@/lib/session";
import { useHydrated } from "@/lib/use-hydrated";
import { Brand } from "./brand";
import { EndpointIcon } from "./flow";
import { HeroArt } from "./home/hero-art";
import { Status } from "./report";
import { ScanArt } from "./scan-art";
import type { PreviewRoute } from "./setup";
import { ToolHeader } from "./tool-header";
import { Button } from "./ui/button";
import { Textarea } from "./ui/input";

type Apply = (route: PreviewRoute) => void;

const formats = {
  transparent: "Transparent address",
  sapling: "Sapling address",
  unified: "Unified address",
  tex: "TEX address",
};
const networks = { mainnet: "Mainnet", testnet: "Testnet", regtest: "Regtest" };
const receivers = {
  p2pkh: "P2PKH",
  p2sh: "P2SH",
  pqP2sh: "PQ P2SH",
  orchard: "Orchard",
  sapling: "Sapling",
  unknown: "Unknown receiver",
};
const reasons = {
  network:
    "This address belongs to a test network. The simulator models Zcash mainnet only. Check which network the recipient uses.",
  tex: "The final payment must come from transparent funds. The sending and receiving addresses and amount are public on that step. A wallet may need an extra transaction to use shielded funds. This simulator only models one step.",
  metadata:
    "This address includes extra instructions that may limit how it can be used. QuantumLens can’t check them. Review the address in a compatible wallet.",
  unknown:
    "Part of this address is unfamiliar. QuantumLens can’t tell which payment type a wallet would use. Check with the recipient or a compatible wallet.",
  unsupported:
    "The simulator can’t model this combination of payment types. Confirm the full address with the recipient.",
};
function summary(info: AddressInspection) {
  if (info.limitation) return reasons[info.limitation];
  if (info.options.length > 1)
    return "This address accepts shielded or transparent payments. Your wallet chooses the type.";
  if (info.options[0]?.to === "shielded")
    return "Only shielded payments work here. What stays private depends on the funds your wallet uses.";
  return "This address only accepts transparent payments. The recipient’s address and amount are public.";
}

const fields = [
  ["sender", "Your address"],
  ["recipient", "Recipient address"],
  ["amount", "Amount"],
  ["fee", "Network fee"],
] as const;

function describe(option: PaymentOption, from: Endpoint) {
  if (option.restrictedSources.includes(from))
    return "This payment would add new funds to Sapling. Mainnet no longer allows that.";
  const view = option.bySource[from];
  if (view.amount === "inferable")
    return "Your address is public. The recipient’s address stays hidden, but anyone can work out the amount from the total entering the shielded pool in this example.";
  if (view.amount === "hidden")
    return "Both addresses and the amount stay hidden when the payment stays in one shielded pool. Anyone can still see the fee and when you paid.";
  if (view.sender === "hidden")
    return "Your address stays hidden. Anyone can see which transparent address received the payment and exactly how much you sent.";
  return "Anyone can see both addresses and the amount. They can also follow other public payments involving those addresses.";
}

function receiverNote({ to, receivers: types }: PaymentOption, from: Endpoint) {
  if (to === "shielded") {
    if (!types.includes("orchard"))
      return from === "shielded"
        ? "This example requires existing Sapling funds. Check support in your wallet or ask for an address with an Orchard receiver."
        : "Ask for a Unified Address with an Orchard receiver and check that your wallet supports Ironwood.";
    return "An Orchard receiver can accept funds in Ironwood. The old Orchard pool is restricted. Check your wallet’s funding pool because moving between pools can reveal the amount.";
  }
  if (to === "pqTransparent")
    return "PQ P2SH uses post-quantum signatures. These change how spending is authorized. The payment details are still public.";
  return `${types.map((r) => receivers[r]).join(" and ")} ${types.length === 1 ? "is a transparent address type" : "are transparent address types"}. To hide the destination, use a shielded option if available or ask the recipient for a shielded address.`;
}

function jump(id: string) {
  const target = document.getElementById(id);
  target?.focus({ preventScroll: true });
  target?.scrollIntoView({ block: "start" });
}

function Comparison({
  info,
  apply,
  from,
  setFrom,
}: {
  info: AddressInspection;
  apply: Apply;
  from: Endpoint;
  setFrom: (e: Endpoint) => void;
}) {
  const firstAvailable = info.options.find((option) => !option.restrictedSources.includes(from));
  return (
    <div className="inspect-comparison">
      <fieldset className="inspect-source">
        <legend>Simulate sending from</legend>
        <div>
          {choices.map((type) => (
            <label key={type} data-endpoint={type}>
              <input
                type="radio"
                className="sr-only"
                name="source"
                value={type}
                checked={from === type}
                onChange={() => setFrom(type)}
              />
              <EndpointIcon type={type} size={18} />
              {endpoints[type].label}
            </label>
          ))}
        </div>
      </fieldset>
      <div className="inspect-grid">
        <table>
          <caption className="sr-only">
            What someone can see on the blockchain when you send from a{" "}
            {endpoints[from].label.toLowerCase()} address
          </caption>
          <thead>
            <tr>
              <th scope="col">Send to</th>
              {info.options.map(({ to, receivers: types }) => (
                <th scope="col" data-endpoint={to} key={to}>
                  <span>
                    <EndpointIcon type={to} size={18} />
                    {endpoints[to].label}
                  </span>
                  <small>{types.map((r) => receivers[r]).join(" · ")}</small>
                  {from !== "shielded" &&
                    types.includes("orchard") &&
                    types.includes("sapling") && <small>Ironwood only</small>}
                </th>
              ))}
            </tr>
          </thead>
          <tbody key={from}>
            {fields.map(([id, label]) => (
              <tr key={id}>
                <th scope="row">{label}</th>
                {info.options.map(({ to, bySource, restrictedSources }) => (
                  <td key={to}>
                    {restrictedSources.includes(from) ? (
                      "Unavailable"
                    ) : (
                      <Status value={bySource[from][id]} />
                    )}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr>
              <th scope="row">Preview</th>
              {info.options.map(({ to, restrictedSources }) => (
                <td key={to}>
                  <Button
                    variant={to === firstAvailable?.to ? "default" : "outline"}
                    disabled={restrictedSources.includes(from)}
                    aria-label={`Simulate ${endpoints[to].label.toLowerCase()} payment`}
                    aria-describedby="inspect-handoff"
                    onClick={() => apply({ from, to })}
                  >
                    Simulate <ArrowRight size={16} />
                  </Button>
                </td>
              ))}
            </tr>
          </tfoot>
        </table>
      </div>
      <p className="inspect-takeaway" aria-live="polite">
        {info.options.some((o) => o.restrictedSources.includes(from))
          ? "No new funds can enter Sapling. To model existing Sapling funds, select Shielded."
          : from === "shielded"
            ? "Sending from shielded funds keeps your address hidden."
            : from === "pqTransparent"
              ? "PQ means post-quantum. These signatures still leave your sending address public."
              : "Sending from transparent funds makes your address public."}{" "}
        {info.options.some((option) => option.bySource[from].amount === "hidden") &&
          "The shielded option hides the amount within one pool."}
        {info.options.some(
          (option) =>
            !option.restrictedSources.includes(from) &&
            option.bySource[from].amount === "inferable",
        ) && "“Inferable” means someone can calculate the amount from other public details."}
      </p>
    </div>
  );
}

function OptionDetails({ info, from }: { info: AddressInspection; from: Endpoint }) {
  return (
    <section className="inspect-details" aria-labelledby="options-title" id="options" tabIndex={-1}>
      <div className="home-width inspect-spread">
        <div>
          <h2 id="options-title">
            {info.options.length > 1 ? "What each option reveals." : "What this payment reveals."}
          </h2>
          <p>
            These examples assume one recipient, no other public outputs and no transfers between
            shielded pools. Your wallet may build a different transaction.
          </p>
          <Button variant="link" className="pc-link" onClick={() => jump("comparison")}>
            <ArrowUp size={17} /> Compare again
          </Button>
        </div>
        <div className="inspect-options">
          {info.options.map((option) => (
            <div key={option.to}>
              <h3>
                <span data-endpoint={from}>
                  <EndpointIcon type={from} /> {endpoints[from].label}
                </span>
                <ArrowRight size={19} aria-label="to" />
                <span data-endpoint={option.to}>
                  <EndpointIcon type={option.to} /> {endpoints[option.to].label}
                </span>
              </h3>
              <p>{describe(option, from)}</p>
              <p>{receiverNote(option, from)}</p>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

function Scope() {
  return (
    <section
      className="inspect-scope home-width inspect-spread"
      aria-labelledby="scope-title"
      id="scope"
      tabIndex={-1}
    >
      <h2 id="scope-title">What this check covers.</h2>
      <div>
        <div>
          <ScanLine />
          <div>
            <h3>Address format</h3>
            <p>
              QuantumLens reads the network and payment types encoded in the address. It can’t
              verify who owns it, check a balance or tell which option your wallet will use.
            </p>
          </div>
        </div>
        <div>
          <LockKeyhole />
          <div>
            <h3>Local inspection</h3>
            <p>
              A QR image stays on this device.{" "}
              <span id="qr-format">
                Choose a PNG or JPEG up to 6 MB and 16,777,216 pixels with one public address.
              </span>{" "}
              The check clears the address field on success. Your clipboard may still hold a copy.
            </p>
          </div>
        </div>
        <div>
          <Wallet />
          <div>
            <h3>Before you send</h3>
            <p>
              Confirm the full address with the recipient. Check the payment type, amount and fee in
              your wallet before you approve a real payment. QuantumLens can’t move funds.
            </p>
          </div>
        </div>
      </div>
    </section>
  );
}

export function Inspector({
  apply,
  standalone,
  returning,
  back,
}: {
  apply: Apply;
  standalone: boolean;
  returning: boolean;
  back: () => void;
}) {
  const ready = useHydrated();
  const source = useSession((state) => state.draft.from);
  const sampleAmount = useSession((state) =>
    state.isExample && !hasChanges(state) ? state.draft.amount : null,
  );
  const [from, setFrom] = useState(source);
  const [input, setInput] = useState("");
  const [info, setInfo] = useState<AddressInspection | null>(null);
  const [error, setError] = useState<{ message: string }>();
  const [busy, setBusy] = useState(false);
  const cancel = useRef<() => void>(undefined);
  const address = useRef<HTMLTextAreaElement>(null);
  const result = info ?? inspectionExample;
  const showResults = !input && !busy && !error;
  const example = !info;

  useEffect(() => () => cancel.current?.(), []);
  useEffect(() => {
    if (info) jump("comparison");
  }, [info]);
  // Return focus before the error and recovery button become interactive.
  useLayoutEffect(() => {
    if (error && !busy) address.current?.focus();
  }, [error, busy]);

  function checkAnother() {
    setError(undefined);
    setInput("");
    setInfo(null);
    setFrom(source);
    address.current?.focus({ preventScroll: true });
    address.current?.scrollIntoView({ block: "center" });
  }

  function inspect(file?: File) {
    if (busy || (!file && !input.trim())) return;
    if (input.length > 2048) {
      setError({
        message: "This entry is too long. Use one Zcash address of up to 2,048 characters.",
      });
      return;
    }
    if (/^zcash:/i.test(input.trim())) {
      setError({
        message: "This looks like a payment link. Paste only the recipient’s Zcash address.",
      });
      return;
    }
    setError(undefined);
    setBusy(true);
    if (file) {
      setInfo(null);
      setFrom(source);
    }
    cancel.current = analyze(
      file ? { type: "qr", file } : { type: "inspect", address: input },
      (result) => {
        setBusy(false);
        if (result.type === "inspection" && result.info) {
          setInput("");
          setInfo(result.info);
        } else {
          setError({
            message: file
              ? "Use a PNG or JPEG up to 6 MB and 16,777,216 pixels with one public Zcash address only. Try cropping to the QR code or paste the address."
              : result.type === "error"
                ? "Local inspection couldn’t run. Check that your browser allows WebAssembly and workers."
                : "Invalid or unsupported address. Copy the full Zcash address and try again.",
          });
        }
      },
    );
  }

  return (
    <div className="landing tool-page inspector-page" id="inspector-top" tabIndex={-1}>
      <button type="button" className="skip-link" onClick={() => jump("address")}>
        Skip to address
      </button>
      <ToolHeader standalone={standalone} returning={returning} back={back}>
        <button type="button" onClick={() => jump("address")}>
          Check address
        </button>
        {showResults && (
          <button type="button" onClick={() => jump("comparison")}>
            {example ? "Example" : result.limitation ? "Your result" : "Your options"}
          </button>
        )}
        <button type="button" onClick={() => jump("scope")}>
          What we check
        </button>
      </ToolHeader>
      <main id="inspector-main">
        <section className="home-hero home-width" aria-labelledby="inspect-title">
          <div className="hero-message">
            <div className="pc-name">
              <LockKeyhole size={17} /> Your entry stays on this device
            </div>
            <h1 className="ts-title" id="inspect-title" tabIndex={-1}>
              Address <br />
              <span>inspector.</span>
            </h1>
            <p>Check which payments a Zcash address accepts and what the blockchain would show.</p>
            {/* WebKit needs autocomplete off on the owning form to forget entries on Back. */}
            <form
              className="inspect-entry"
              autoComplete="off"
              onSubmit={(event) => event.preventDefault()}
            >
              <div className="inspect-label">
                <label htmlFor="address">Recipient address</label>
                {!input && (
                  <label className="qr-select">
                    <QrCode size={16} />
                    Read QR image
                    <input
                      type="file"
                      accept="image/png,image/jpeg"
                      aria-describedby="qr-format"
                      className="sr-only"
                      disabled={!ready || busy}
                      onChange={(event) => {
                        const file = event.target.files?.[0];
                        event.target.value = "";
                        if (file) inspect(file);
                      }}
                    />
                  </label>
                )}
                {input && (
                  <Button variant="link" size="sm" disabled={busy} onClick={checkAnother}>
                    Clear
                  </Button>
                )}
              </div>
              <Textarea
                id="address"
                ref={address}
                className="control"
                disabled={!ready || busy}
                rows={2}
                placeholder="Paste a public Zcash address"
                autoComplete="off"
                autoCorrect="off"
                autoCapitalize="none"
                spellCheck={false}
                aria-invalid={Boolean(error)}
                aria-describedby={error ? "address-error address-help" : "address-help"}
                value={input}
                onChange={(event) => {
                  setInput(event.target.value);
                  setInfo(null);
                  setError(undefined);
                  setFrom(source);
                }}
                onKeyDown={(event) => {
                  if (event.key === "Enter" && !event.nativeEvent.isComposing) {
                    event.preventDefault();
                    inspect();
                  }
                }}
              />
              {error && (
                <div role="alert" id="address-error">
                  {error.message}
                </div>
              )}
              <div id="address-help">Never enter a seed phrase, private key or viewing key.</div>
              <div className="hero-actions">
                {showResults ? (
                  <>
                    <Button
                      size="lg"
                      className="ts-button"
                      disabled={!ready}
                      onClick={() => jump("comparison")}
                    >
                      {example ? "Try an example" : "View result"} <ArrowDown size={17} />
                    </Button>
                    <span className="text-sm text-muted-foreground">
                      {example ? "No address needed" : "Address field cleared"}
                    </span>
                  </>
                ) : error && !input ? (
                  <Button size="lg" className="ts-button" onClick={checkAnother}>
                    <RotateCcw size={17} /> Start over
                  </Button>
                ) : (
                  <Button
                    size="lg"
                    className="ts-button"
                    onClick={() => inspect()}
                    disabled={busy || !input.trim()}
                  >
                    <ScanLine size={19} />
                    {busy ? "Inspecting…" : "Inspect address"}
                  </Button>
                )}
              </div>
            </form>
          </div>
          <HeroArt model="lens">
            <ScanArt />
          </HeroArt>
        </section>

        {showResults && (
          <>
            <section
              id="comparison"
              className="home-width inspect-spread inspect-result"
              aria-labelledby="result-title"
              aria-describedby="inspection-origin inspection-summary"
              tabIndex={-1}
            >
              <div className="inspect-intro">
                <div className="inspect-meta" id="inspection-origin">
                  {example ? (
                    <span>
                      <FlaskConical size={17} /> Example
                    </span>
                  ) : (
                    <span>
                      <CircleCheck size={17} /> Address cleared
                    </span>
                  )}
                  {networks[result.network]}
                </div>
                <h2 id="result-title">{formats[result.format]}</h2>
                {!result.limitation && <p id="inspection-summary">{summary(result)}</p>}
              </div>
              {result.limitation ? (
                <div className="inspect-limited">
                  <h3>
                    <CircleAlert size={22} />{" "}
                    {result.limitation === "tex"
                      ? "Transparent funds required"
                      : "Simulation unavailable"}
                  </h3>
                  <p id="inspection-summary">{summary(result)}</p>
                  <p>
                    Detected types ·{" "}
                    {Array.from(new Set(result.receivers.map((r) => receivers[r]))).join(" · ")}
                  </p>
                </div>
              ) : (
                <div>
                  <Comparison info={result} from={from} setFrom={setFrom} apply={apply} />
                  <div className="inspect-handoff" id="inspect-handoff">
                    <ShieldCheck size={19} />
                    <span>
                      The simulator gets only the payment types. It uses{" "}
                      {sampleAmount
                        ? `the example amount of ${sampleAmount} ZEC`
                        : "your payment amount, if entered"}
                      . No funds move.
                    </span>
                  </div>
                </div>
              )}
              <Button variant="link" className="pc-link inspect-retry" onClick={checkAnother}>
                <RotateCcw size={16} />
                {example ? "Check your address" : "Check another"}
              </Button>
            </section>
            {!result.limitation && <OptionDetails info={result} from={from} />}
          </>
        )}
        <Scope />
      </main>
      <footer className="home-width home-footer">
        <Brand />
        <span>Privacy Matters.</span>
        <button type="button" onClick={() => jump("inspector-top")}>
          Back to top <ArrowUp size={16} />
        </button>
      </footer>
    </div>
  );
}
