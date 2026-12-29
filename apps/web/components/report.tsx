import type { PrivacyReport, Visibility } from "@quantumlens/core";
import {
  ArrowRight,
  ArrowUp,
  ChartNoAxesCombined,
  Check,
  ChevronDown,
  Coins,
  Eye,
  EyeOff,
  PencilLine,
  ReceiptText,
  ScanEye,
  ShieldCheck,
  Undo2,
  UserRound,
  Wallet,
} from "lucide-react";
import { motion } from "motion/react";
import type { Ref } from "react";
import { endpoints, hasChanges, useSession } from "@/lib/session";
import { Button } from "./ui/button";

const labels = { hidden: "Hidden", public: "Public", inferable: "Inferable" };
export const reportRows = [
  { id: "sender", label: "Sender address", Icon: Wallet },
  { id: "recipient", label: "Recipient address", Icon: UserRound },
  { id: "amount", label: "Transfer amount", Icon: Coins },
  { id: "fee", label: "Network fee", Icon: ReceiptText },
] as const;
export const explanations = {
  sender: {
    hidden: "Someone reading the blockchain can’t see the shielded address you sent from.",
    public:
      "Anyone can trace the funds back to the transparent addresses that paid for this transaction. An address alone doesn’t identify its owner.",
  },
  recipient: {
    hidden:
      "The blockchain hides the recipient’s address. The recipient can still see the payment in their wallet.",
    public: "Anyone can read the address you paid and follow other public payments to and from it.",
  },
  amount: {
    hidden:
      "This example keeps the payment in one shielded pool. The recipient knows the amount. People reading the blockchain can’t see it.",
    public: "Anyone can see the exact amount sent to a transparent address on the blockchain.",
    inferable:
      "Anyone can see the total entering the shielded pool. With one recipient and no other payments in this example, that reveals the individual payment amount.",
  },
  fee: {
    public:
      "The fee for processing the payment is public, even when both addresses are shielded. Your wallet sets the fee. This simulator doesn’t estimate it.",
  },
};

export function verdict({ visibility }: PrivacyReport) {
  if (visibility.sender === "hidden" && visibility.recipient === "hidden")
    return "Shielded payment";
  return visibility.sender === "public" && visibility.recipient === "public"
    ? "Fully public"
    : "Partially public";
}

export function explanation({ visibility }: PrivacyReport) {
  if (visibility.sender === "hidden") {
    if (visibility.recipient === "hidden")
      return "Both addresses and the amount stay hidden in this shielded pool. Anyone can still see the fee and when you paid.";
    return "Anyone can see the recipient’s address and how much you sent. Your address stays hidden.";
  }
  if (visibility.recipient === "hidden")
    return "Your address is public. The recipient’s address stays hidden, but someone can work out the amount.";
  return "Anyone can see both addresses, the amount you sent and the network fee on the blockchain.";
}

export function Status({ value }: { value: Visibility }) {
  const Icon = value === "hidden" ? EyeOff : value === "public" ? Eye : ScanEye;
  return (
    <span className="visibility" data-value={value}>
      <Icon size={17} />
      {labels[value]}
    </span>
  );
}

function Findings({ report }: { report: PrivacyReport }) {
  const shielded =
    report.visibility.sender === "hidden" && report.visibility.recipient === "hidden";
  const Icon = shielded ? ShieldCheck : report.visibility.amount === "inferable" ? ScanEye : Eye;
  return (
    <>
      <div className="finding" data-shielded={shielded}>
        <div className="finding-symbol">
          <Icon size={27} strokeWidth={1.7} />
        </div>
        <div id="report-outcome">
          <h3>{verdict(report)}</h3>
          <p>{explanation(report)}</p>
        </div>
      </div>
      <div className="details">
        {reportRows.map(({ id, label, Icon }) => {
          const value = report.visibility[id];
          const text: Partial<Record<Visibility, string>> = explanations[id];
          return (
            <details key={id} name="visibility">
              <summary>
                <Icon size={19} />
                <span>{label}</span>
                <Status value={value} />
                <ChevronDown className="caret" size={17} />
              </summary>
              <p>{text[value]}</p>
            </details>
          );
        })}
      </div>
      {(report.to === "pqTransparent" || report.from === "pqTransparent") && (
        <p className="pq-note">
          Post-quantum signatures protect spending. A PQ transparent address is still public.
        </p>
      )}
    </>
  );
}

export function Report({
  ref,
  notice,
  onUndo,
  onEdit,
}: {
  ref: Ref<HTMLElement>;
  notice: string;
  onUndo: () => void;
  onEdit: () => void;
}) {
  const { report, revision, isExample } = useSession();
  const changed = useSession(hasChanges);
  const feedback = changed ? "" : notice;
  return (
    <section
      tabIndex={-1}
      ref={ref}
      className="panel report"
      aria-labelledby="report-title"
      aria-describedby={changed ? "report-draft report-draft-help" : "report-outcome"}
    >
      <div className="panel-top">
        <h2 id="report-title">
          <ChartNoAxesCombined />
          Privacy report
        </h2>
        <span role="status" className="report-state">
          {feedback ? (
            <>
              <Check size={16} />
              {feedback}
            </>
          ) : changed ? (
            "Draft"
          ) : isExample ? (
            "Example"
          ) : (
            "Simulated"
          )}
        </span>
      </div>

      {changed ? (
        <div className="pending">
          <div className="pending-copy">
            <PencilLine size={28} />
            <h3 id="report-draft">Your payment has changed</h3>
            <p id="report-draft-help">
              Choose “Simulate transaction” to see what the new payment would reveal.
            </p>
            <Button variant="link" onClick={onUndo}>
              <Undo2 size={16} /> Undo changes
            </Button>
          </div>
          <details className="previous">
            <summary>
              Previous report <ChevronDown className="caret" size={17} />
            </summary>
            <p>
              {endpoints[report.from].label} to {endpoints[report.to].label}
              {report.amount && ` · ${report.amount} ZEC`}
            </p>
            <Findings report={report} />
          </details>
        </div>
      ) : (
        <motion.div
          key={revision}
          className="findings"
          initial={revision ? { opacity: 0.6 } : false}
          animate={{ opacity: 1 }}
          transition={{ duration: 0.26 }}
        >
          <div className="report-route">
            <div>
              <span data-endpoint={report.from}>{endpoints[report.from].label}</span>
              <ArrowRight size={15} />
              <span className="sr-only">to</span>
              <span data-endpoint={report.to}>{endpoints[report.to].label}</span>
            </div>
            {report.amount && (
              <span>
                {report.amount} <span>ZEC</span>
              </span>
            )}
          </div>
          <Findings report={report} />
        </motion.div>
      )}
      <Button variant="link" className="edit-payment" onClick={onEdit}>
        Edit payment
        <ArrowUp size={16} />
      </Button>
    </section>
  );
}
