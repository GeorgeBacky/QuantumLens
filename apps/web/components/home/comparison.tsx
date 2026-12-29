"use client";

import { ArrowRight, ArrowUpRight, Eye, EyeOff, ShieldCheck } from "lucide-react";
import { useState } from "react";
import { examples } from "@/generated/examples";

const labels = {
  sender: "Sender address",
  recipient: "Recipient address",
  amount: "Payment amount",
  fee: "Network fee",
} as const;

export function Comparison() {
  const [to, setTo] = useState<"transparent" | "shielded">("transparent");
  const isShielded = to === "shielded";
  const report = examples[to];
  return (
    <section className="home-split comparison" id="example" aria-labelledby="comparison-title">
      <div className="home-copy">
        <h2 id="comparison-title">Same payment, different privacy.</h2>
        <p>
          Imagine sending {report.amount} ZEC from a shielded address. Switch the recipient’s
          address type to see what anyone can read on the blockchain.
        </p>
        <fieldset>
          <legend>Recipient address type</legend>
          <div>
            <button type="button" aria-pressed={!isShielded} onClick={() => setTo("transparent")}>
              <Eye />
              Transparent
            </button>
            <button type="button" aria-pressed={isShielded} onClick={() => setTo("shielded")}>
              <ShieldCheck />
              Shielded
            </button>
          </div>
        </fieldset>
      </div>
      <div className="sample" data-shielded={isShielded}>
        <div className="sample-top">
          <span>
            <ShieldCheck />
            Shielded
          </span>
          <ArrowRight aria-hidden="true" />
          <span>
            {isShielded ? <ShieldCheck /> : <Eye />}
            {isShielded ? "Shielded" : "Transparent"}
          </span>
        </div>
        <dl>
          {(Object.keys(labels) as Array<keyof typeof labels>).map((id) => {
            const hidden = report.visibility[id] === "hidden";
            return (
              <div key={id}>
                <dt>{labels[id]}</dt>
                <dd data-hidden={hidden}>
                  {hidden ? <EyeOff /> : <Eye />}
                  {hidden ? "Hidden" : "Public"}
                </dd>
              </div>
            );
          })}
        </dl>
        <p aria-live="polite">
          {isShielded
            ? "Within one shielded pool, both addresses and the amount stay hidden. The fee is still public."
            : "The recipient’s address and the amount are public, even though the sender’s address is hidden."}
        </p>
        <a
          className="home-text-link"
          href={isShielded ? "/simulator/#shielded-example" : "/simulator/"}
        >
          Open this example <ArrowUpRight size={17} />
        </a>
      </div>
    </section>
  );
}
