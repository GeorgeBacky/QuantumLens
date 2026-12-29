"use client";

import { ArrowUpRight, Eye, EyeOff, ScanEye, ShieldCheck } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { examples } from "@/generated/examples";
import { routes } from "@/lib/examples";

const labels = {
  sender: "Sender address",
  recipient: "Recipient address",
  amount: "Payment amount",
  fee: "Network fee",
} as const;
const visibility = {
  public: { title: "Public", icon: Eye },
  inferable: { title: "Inferable", icon: ScanEye },
  hidden: { title: "Hidden", icon: EyeOff },
} as const;
const options = {
  transparent: { title: "Transparent", icon: Eye },
  shielded: { title: "Shielded", icon: ShieldCheck },
} as const;
type Mode = keyof typeof options;
const presets = {
  transparent: {
    hash: "",
    summary:
      "Anyone can see the recipient’s address and the amount. The sender’s address stays hidden.",
  },
  shielded: {
    hash: "#shielded-example",
    summary:
      "Within the same shielded pool, both addresses and the amount stay hidden. The fee is public.",
  },
  shielding: {
    hash: "#shielding-example",
    summary:
      "The sender’s address is public and the recipient’s is hidden. With one recipient, the public pool total reveals the amount.",
  },
  publicPayment: {
    hash: "#public-example",
    summary: "Anyone can see both addresses, the amount and the fee on the blockchain.",
  },
} satisfies Record<keyof typeof examples, { hash: string; summary: string }>;

function AddressChoice({
  label,
  value,
  onChange,
}: {
  label: string;
  value: Mode;
  onChange: (mode: Mode) => void;
}) {
  return (
    <fieldset>
      <legend>{label}</legend>
      <div>
        {(["transparent", "shielded"] as const).map((mode) => {
          const { title, icon: Icon } = options[mode];
          return (
            <Button
              key={mode}
              variant="ghost"
              aria-pressed={mode === value}
              onClick={() => onChange(mode)}
            >
              <Icon aria-hidden="true" />
              {title}
            </Button>
          );
        })}
      </div>
    </fieldset>
  );
}

export function Comparison() {
  const [from, setFrom] = useState<Mode>("shielded");
  const [to, setTo] = useState<Mode>("transparent");
  const choice = routes[from][to];
  const report = examples[choice];
  const { hash, summary } = presets[choice];
  return (
    <section className="home-split comparison" id="example" aria-labelledby="comparison-title">
      <div className="home-copy">
        <h2 id="comparison-title">Same payment, different privacy.</h2>
        <p>
          Change either address type to see what the blockchain reveals about a {report.amount} ZEC
          payment.
        </p>
        <AddressChoice label="Send from" value={from} onChange={setFrom} />
        <AddressChoice label="Send to" value={to} onChange={setTo} />
      </div>
      <div className="sample">
        <h3 className="font-semibold">What others can see</h3>
        <dl>
          {(Object.keys(labels) as Array<keyof typeof labels>).map((id) => {
            const state = report.visibility[id];
            const { title, icon: Icon } = visibility[state];
            return (
              <div key={id}>
                <dt>{labels[id]}</dt>
                <dd data-state={state}>
                  <Icon aria-hidden="true" />
                  {title}
                </dd>
              </div>
            );
          })}
        </dl>
        <p role="status" aria-atomic="true">
          {summary}
        </p>
        <a className="home-text-link" href={`/simulator/${hash}`}>
          Open this example <ArrowUpRight size={17} aria-hidden="true" />
        </a>
      </div>
    </section>
  );
}
