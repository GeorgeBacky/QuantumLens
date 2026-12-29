import React, { useId } from "react";
import { ScanSearchIcon } from "lucide-react";
import { Inset } from "../../ui/Card";
import Icon from "../../ui/Icon";
import type { PrivacyReview } from "../quantumLens";
import styles from "./QuantumLensReview.module.css";

type Props = { review: PrivacyReview | null; pending?: boolean };
type Assessment = Exclude<PrivacyReview, { status: "unavailable" }>;
type Exposure = Assessment["sender"];

const visibility: Record<Exposure, string> = {
  hidden: "hidden",
  public: "public",
  inferable: "can be inferred",
  unknown: "unknown",
};

// Only known explanations reach the screen. A diagnostic may contain wallet data.
const explanations = new Map([
  ["inactive-upgrade", "NU8 is not active on this network yet."],
  ["unsupported-network", "QuantumLens does not support this network."],
  ["size-limit", "This transaction is too large to review."],
  ["unsupported-plan", "QuantumLens cannot assess this payment plan."],
  ["invalid-summary", "Check the payment details in Zingo and try again."],
  ["split-memo", "A long memo was split across payments, so the results cannot be matched to recipients."],
]);

const summary = (review: PrivacyReview | null, pending: boolean): string => {
  if (pending) return "Checking what others could see on the blockchain…";
  if (!review || review.status === "unavailable") {
    const message = explanations.get(review?.reason ?? "") ?? "Check your payment in Zingo and try again.";
    return `Review unavailable. ${message}`;
  }
  if (review.status === "restricted")
    return "QuantumLens cannot assess this route. Check the payment details in Zingo.";
  if (review.status === "partial") return "Partial review of what others could see on the blockchain.";
  return "What others could see on the blockchain";
};

const Field = ({ label, value }: { label: string; value: Exposure }) => (
  <span className={styles.field}>
    {label} <strong className={styles[value]}>{visibility[value]}</strong>
  </span>
);

const Details = ({ recipients, sender, change, fee }: Assessment) => (
  <>
    <ol className={styles.payments} aria-label="Payment visibility" tabIndex={recipients.length > 4 ? 0 : undefined}>
      {recipients.map(({ address, amount }, index) => (
        <li key={index}>
          <strong>Payment {index + 1}</strong>
          <Field label="Address" value={address} />
          <Field label="Amount" value={amount} />
        </li>
      ))}
    </ol>
    <div className={styles.transaction} tabIndex={change.length > 4 ? 0 : undefined}>
      <Field label="Sender address" value={sender} />
      {change.length === 0 && <span>No change</span>}
      {change.map((value, index) => (
        <Field
          key={index}
          label={change.length === 1 ? "Change address" : `Change address ${index + 1}`}
          value={value}
        />
      ))}
      <Field label="Fee" value={fee} />
    </div>
  </>
);

export const QuantumLensReview = ({ review, pending = false }: Props) => {
  const titleId = useId();
  const assessment = !pending && review && review.status !== "unavailable" ? review : null;
  const simulation = assessment?.scope === "regtest-simulation";
  return (
    <Inset className={styles.panel} role="region" aria-labelledby={titleId} lang="en">
      <div className={styles.header}>
        <h3 id={titleId}>
          <Icon icon={ScanSearchIcon} size="md" />
          QuantumLens Privacy Review
        </h3>
        {assessment && (
          <span className={simulation ? styles.warning : undefined}>
            {simulation ? "Regtest simulation" : "Mainnet · NU8 model"}
          </span>
        )}
      </div>
      <div role="status" className={!pending && assessment?.status !== "modeled" ? styles.warning : undefined}>
        {summary(review, pending)}
      </div>
      {assessment && assessment.status !== "restricted" && <Details {...assessment} />}
    </Inset>
  );
};
