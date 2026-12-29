import React, { useCallback, useId, useLayoutEffect, useRef, useState } from "react";
import { ArrowLeftRightIcon } from "lucide-react";
import Button from "../../ui/Button";
import { Inset } from "../../ui/Card";
import { parseReview, type PrivacyReview, type WalletReview } from "../quantumLens";
import { previewAlternative } from "../useQuantumLens";
import styles from "./QuantumLensCompare.module.css";

type Props = {
  review: WalletReview;
  disabled: boolean;
  onBusy: (active: boolean) => void;
  onEdit: () => void;
};
type Assessment = Exclude<PrivacyReview, { status: "unavailable" }>;
type Result = { decision: "recommended" | "tradeoff" | "incomplete"; fee: number; privacy: Assessment };

const publicChange = (p: Assessment) => p.change.filter((value) => value === "public").length;
const validFee = (fee: number) => Number.isSafeInteger(fee) && fee > 0 && fee <= 21_000_000 * 100_000_000;

function consistent(p: PrivacyReview, alternative: boolean): p is Assessment {
  if (p.status === "unavailable" || p.status === "restricted" || p.recipients.length !== 1) return false;
  if (p.sender === "inferable" || p.change.includes("inferable") || p.fee !== "public") return false;
  if (p.status === "modeled" && (p.sender === "unknown" || p.change.includes("unknown"))) return false;
  const { address, amount } = p.recipients[0];
  if (!alternative) return address === "public" && amount === "public";
  if (address !== "hidden" || amount === "public") return false;
  if (amount === "unknown") return p.status === "partial";
  // A known shielded amount requires one source pool and change back to that pool.
  return (
    p.sender !== "unknown" && (amount !== "hidden" || p.sender === "hidden") && p.change.every((c) => c === p.sender)
  );
}

// Accept only a comparison for this review. A hidden recipient strictly improves address
// exposure, so neither a tie nor a recommendation for the original is consistent here.
function parseComparison(raw: string, review: WalletReview): Result | null {
  const before = review.privacy;
  if (!consistent(before, false) || !validFee(review.fee) || typeof raw !== "string" || raw.length > 4096) return null;
  try {
    const data = JSON.parse(raw);
    if (!data || typeof data !== "object" || Object.keys(data).length !== 4) return null;
    const { decision, recommendedIndex, fee, privacy } = data;
    const parsed = parseReview(JSON.stringify({ reviewId: review.reviewId, fee, privacy }), 1);
    if (!parsed || !validFee(parsed.fee)) return null;
    const after = parsed.privacy;
    if (!consistent(after, true) || before.scope !== after.scope || before.model !== after.model) return null;
    const limited = before.status === "partial" || after.status === "partial";
    const loses =
      (before.sender === "hidden" && after.sender === "public") || publicChange(after) > publicChange(before);
    const expected = limited ? "incomplete" : loses ? "tradeoff" : "recommended";
    if (decision !== expected || recommendedIndex !== (expected === "recommended" ? 1 : null)) return null;
    return { decision: expected, privacy: after, fee: parsed.fee };
  } catch {
    return null;
  }
}

const label = { hidden: "Hidden", public: "Public", inferable: "Can be inferred", unknown: "Unknown" };
const explanation = {
  recommended: "The Unified Address reveals less on the blockchain. Check the fee before you decide.",
  tradeoff: "The Unified Address hides the recipient but exposes more about the sender or change.",
  incomplete: "The review is partial. QuantumLens cannot recommend either option.",
};

function changeSummary(p: Assessment) {
  if (p.change.length === 0) return "None";
  const unknown = p.change.filter((x) => x === "unknown").length;
  return `${publicChange(p)} public` + (unknown ? `, ${unknown} unknown` : ` of ${p.change.length}`);
}

const Comparison = ({ before, fee, result }: { before: Assessment; fee: number; result: Result }) => {
  const after = result.privacy;
  const rows = [
    ["Recipient address", label[before.recipients[0].address], label[after.recipients[0].address]],
    ["Amount", label[before.recipients[0].amount], label[after.recipients[0].amount]],
    ["Sender address", label[before.sender], label[after.sender]],
    ["Change addresses", changeSummary(before), changeSummary(after)],
    ["Public fee (zatoshis)", fee.toLocaleString("en-US"), result.fee.toLocaleString("en-US")],
  ];
  return (
    <table className={styles.table} aria-label="What others could see on the blockchain">
      <thead>
        <tr>
          <th scope="col">Payment</th>
          <th scope="col">Original</th>
          <th scope="col">Unified</th>
        </tr>
      </thead>
      <tbody>
        {rows.map(([name, from, to]) => (
          <tr key={name}>
            <th scope="row">{name}</th>
            <td>{from}</td>
            <td className={from === to ? undefined : styles.changed}>{to}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
};

export function QuantumLensCompare({ review, disabled, onBusy, onEdit }: Props) {
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  const generation = useRef(0);
  const timer = useRef<ReturnType<typeof setTimeout>>();
  const [open, setOpen] = useState(false);
  const [waiting, setWaiting] = useState(false);
  const [state, setState] = useState<"empty" | "invalid" | "ready" | "pending" | "error" | Result>("empty");
  const invalidate = useCallback(() => {
    generation.current++;
    clearTimeout(timer.current);
  }, []);

  useLayoutEffect(() => {
    if (!open) return;
    onBusy(true);
    input.current?.focus();
    return () => {
      invalidate();
      onBusy(false);
    };
  }, [open, onBusy, invalidate]);

  const close = useCallback(() => {
    invalidate();
    setOpen(false);
    setState("empty");
  }, [invalidate]);

  useLayoutEffect(close, [review.reviewId, close]);

  // Keep the address in this unsaved input only. Native code checks the full UA and network.
  const edited = () => {
    invalidate();
    const address = input.current?.value ?? "";
    setState(!address ? "empty" : /^[!-~]{1,2048}$/.test(address) ? "ready" : "invalid");
  };
  const compare = async () => {
    const address = input.current?.value;
    if (!open || disabled || waiting || !address || !/^[!-~]{1,2048}$/.test(address)) return;
    invalidate();
    const request = generation.current;
    setWaiting(true);
    setState("pending");
    timer.current = setTimeout(() => {
      invalidate();
      setState("error");
    }, 30_000);
    let response: Result | null = null;
    try {
      const raw = await previewAlternative(review.reviewId, address);
      if (request !== generation.current) return;
      response = parseComparison(raw, review);
    } catch {
      // Transport failures and native diagnostics can include private details.
    } finally {
      // Editing or timing out invalidates the response, not the native call.
      setWaiting(false);
    }
    if (request === generation.current) {
      invalidate();
      setState(response ?? "error");
    }
  };

  if (!consistent(review.privacy, false) || !validFee(review.fee)) return null;
  if (!open) {
    return (
      <Button variant="text" size="small" icon={ArrowLeftRightIcon} disabled={disabled} onClick={() => setOpen(true)}>
        Compare a Unified Address
      </Button>
    );
  }
  const result = typeof state === "object" ? state : null;
  return (
    <Inset className={styles.panel} role="region" aria-label="Compare a Unified Address" lang="en">
      <label htmlFor={id}>Recipient’s full Unified Address</label>
      <div id={`${id}-note`}>
        Verify the full address directly with the recipient. A matching public receiver does not prove ownership.
      </div>
      <div className={styles.entry}>
        <input
          id={id}
          ref={input}
          aria-describedby={`${id}-note`}
          aria-invalid={state === "invalid"}
          autoComplete="off"
          autoCapitalize="off"
          autoCorrect="off"
          spellCheck={false}
          disabled={disabled}
          onChange={edited}
          onKeyDown={(event) => {
            if (event.key === "Enter") {
              event.preventDefault();
              event.stopPropagation();
              void compare();
            }
          }}
        />
        <Button
          variant="secondary"
          size="small"
          busy={waiting}
          disabled={disabled || waiting || state === "empty" || state === "invalid"}
          onClick={compare}
        >
          Compare
        </Button>
      </div>
      <div role="status" className={state === "error" || state === "invalid" ? styles.warning : undefined}>
        {waiting && state !== "pending" && "Waiting for the wallet. You can cancel this review."}
        {!waiting && state === "invalid" && "Enter the full address without spaces."}
        {state === "pending" && "Comparing payment options…"}
        {!waiting && state === "error" && "Comparison unavailable. Check the address and review the payment again."}
        {result && explanation[result.decision]}
      </div>
      {result && <Comparison before={review.privacy} fee={review.fee} result={result} />}
      <div className={styles.actions}>
        <span>Your payment is unchanged.</span>
        <Button variant="quiet" size="small" disabled={waiting} onClick={close}>
          Keep original
        </Button>
        {result && (
          <Button variant="secondary" size="small" disabled={disabled} onClick={() => onEdit()}>
            Edit payment
          </Button>
        )}
      </div>
    </Inset>
  );
}
