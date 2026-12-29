import {
  assessMainnet,
  type MainnetUpgrade,
  mainnetUpgrades,
  reviewedOn,
} from "@quantumlens/core/upgrades";
import { ArrowRight, ArrowUpRight, GitBranch } from "lucide-react";
import { useState } from "react";
import type { Snapshot } from "@/lib/network";
import { SaplingHistory } from "./sapling-history";

const day = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
  year: "numeric",
  timeZone: "UTC",
});
const number = new Intl.NumberFormat("en-US");
const details = {
  NU8: {
    title: "What stays public?",
    impact:
      "NU8 added post-quantum signatures for a new type of transparent address. Its payments still show addresses and amounts. Sapling can no longer gain funds from other pools, but existing funds can move out.",
    action: "Check wallet readiness",
    href: "/readiness/",
  },
  NU7: {
    title: "Blocks arrive more often.",
    impact:
      "Zcash cut the target time between blocks from 75 to 25 seconds. Actual times vary. A wallet can still take longer to show a payment while it syncs or waits for confirmations.",
    action: "See recent blocks",
    href: "#blocks",
  },
  "NU6.3": {
    title: "Ironwood opened for payments.",
    impact:
      "An Orchard receiver in a Unified Address can receive shielded payments in Ironwood. The older Orchard pool still allows funds to leave, but no new value can enter it.",
    action: "Inspect an address",
    href: "/inspector/",
  },
};

type Tip = Snapshot["tip"];

function BranchReading({ tip }: { tip: Tip }) {
  if (!tip)
    return (
      <p className="tip-reading">
        <GitBranch size={18} />
        Branch reading unavailable. The timeline uses published dates.
      </p>
    );
  const { reference, comparison } = assessMainnet(tip.height, tip.branch);
  return (
    <p className="tip-reading" data-check={comparison}>
      <GitBranch size={18} />
      <span>
        Reported branch <code>0x{tip.branch}</code>{" "}
        {!reference
          ? "is outside this timeline"
          : comparison === "match"
            ? `matches ${reference.name}`
            : `differs from the ${reference.name} reference (0x${reference.branch})`}{" "}
        at block {number.format(tip.height)}.
        {comparison === "mismatch" && " Check for a newer upgrade or a delay in the data."}
      </span>
    </p>
  );
}

export function Upgrades({ data, tip }: { data?: Snapshot; tip: Tip }) {
  const [selected, setSelected] = useState<MainnetUpgrade>(mainnetUpgrades[0]);
  const detail = details[selected.name];
  return (
    <section className="net-section" id="upgrades" aria-labelledby="upgrades-title">
      <div className="net-intro">
        <h2 id="upgrades-title">Network upgrades.</h2>
        <p>
          Choose an upgrade to see what changed for payments and which features to check in your
          wallet.
        </p>
      </div>
      <div className="upgrade-layout">
        <fieldset className="upgrade-timeline" aria-label="Recent mainnet upgrades">
          {mainnetUpgrades.map((item) => (
            <label key={item.name}>
              <input
                type="radio"
                name="mainnet-upgrade"
                value={item.name}
                checked={selected === item}
                onChange={() => setSelected(item)}
                autoComplete="off"
              />
              <span>{item.name}</span>
              <time dateTime={item.date}>{day.format(Date.parse(item.date))}</time>
            </label>
          ))}
        </fieldset>
        <div className="upgrade-detail" aria-live="polite" aria-atomic="true">
          <div className="upgrade-block">
            <span>Block {number.format(selected.height)}</span>
            <a
              href={`https://zips.z.cash/zip-${String(selected.zip).padStart(4, "0")}`}
              rel="noopener noreferrer"
              target="_blank"
            >
              ZIP {selected.zip} <ArrowUpRight size={16} />
              <span className="sr-only"> (opens external site)</span>
            </a>
          </div>
          <h3>{detail.title}</h3>
          <p>{detail.impact}</p>
          <a className="home-text-link" href={detail.href}>
            {detail.action}
            <ArrowRight size={17} />
          </a>
        </div>
      </div>
      <div className="upgrade-reading">
        <BranchReading tip={tip} />
        <span>
          Timeline reviewed <time dateTime={reviewedOn}>{day.format(Date.parse(reviewedOn))}</time>
        </span>
      </div>
      {data && <SaplingHistory data={data} />}
    </section>
  );
}
