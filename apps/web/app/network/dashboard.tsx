"use client";

import {
  Activity,
  ArrowDownLeft,
  ArrowUp,
  ArrowUpRight,
  Box,
  Boxes,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Clock3,
  Layers3,
  Pause,
  Play,
  RefreshCw,
  ShieldCheck,
} from "lucide-react";
import { useLayoutEffect, useRef, useState } from "react";
import { Brand } from "@/components/brand";
import { HeroArt } from "@/components/home/hero-art";
import { ToolHeader } from "@/components/tool-header";
import { Button } from "@/components/ui/button";
import { poolNames, type Snapshot } from "@/lib/network";
import { useNetworkFeed } from "./feed";
import { Upgrades } from "./upgrades";

const count = new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 });
const money = new Intl.NumberFormat("en-US", { maximumFractionDigits: 2 });
const signed = new Intl.NumberFormat("en-US", {
  maximumFractionDigits: 2,
  signDisplay: "exceptZero",
});
const short = new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 2 });
const date = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
const clock = new Intl.DateTimeFormat("en-GB", {
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  timeZone: "UTC",
});
const display = (n?: number | null) => (n == null ? "—" : count.format(n));
const fraction = (s: Snapshot) => `${((100 * s.shielded) / s.total).toFixed(2)}%`;
const color = ["#ffca57", "#85e1bd", "#a3b8ff", "#e58e78"];
const poolLabel = {
  ironwood: "Ironwood",
  sapling: "Sapling",
  orchard: "Orchard",
  sprout: "Sprout",
};
function Still() {
  return (
    <svg
      className="network-fallback"
      viewBox="0 0 496 334"
      fill="none"
      stroke="currentColor"
      aria-hidden="true"
    >
      <g transform="translate(248 164) rotate(-23)">
        <circle r="102" fill="#17110a" />
        {Array.from({ length: 10 }, (_, i) => 10 + i * 18).map((angle) => (
          <ellipse key={angle} rx="102" ry="38" opacity=".48" transform={`rotate(${angle})`} />
        ))}
        {[160, 172, 196, 219].map((radius) => (
          <ellipse
            key={radius}
            rx={radius}
            ry={radius * 0.26}
            opacity={radius === 172 ? ".95" : ".38"}
          />
        ))}
        <circle r="5" cx="172" fill="currentColor" />
        <circle r="3" cx="-196" fill="currentColor" />
      </g>
    </svg>
  );
}

type Day = Snapshot["days"][number];
const net = (row: Day) => row.incoming - row.outgoing;

function Flows({ days }: { days: Day[] }) {
  const [range, setRange] = useState(7);
  const [selected, select] = useState<string>();
  const [split, change] = useState(false);
  const group = useRef<HTMLFieldSetElement>(null);
  const rows = days.slice(-range);
  const current = rows.find((row) => row.date === selected) ?? rows.at(-1);
  if (!current)
    return <p className="network-quiet">Daily flow figures are unavailable for this snapshot.</p>;
  const position = rows.indexOf(current);
  const high = Math.max(
    1,
    ...rows.map((row) => (split ? Math.max(row.incoming, row.outgoing) : Math.abs(net(row)))),
  );
  const step = 10 ** Math.floor(Math.log10(high)) / 2;
  const ceiling = Math.ceil(high / step) * step;
  const ratio = (n: number) => `${(Math.abs(n) * 50) / ceiling}%`;
  function focus(index: number) {
    const item = rows[index];
    if (!item) return;
    select(item.date);
    group.current?.querySelectorAll("button")[index]?.focus({ preventScroll: true });
  }
  return (
    <div className="flow-chart">
      <div className="chart-toolbar">
        <fieldset className="net-switch" aria-label="Flow measure">
          {[false, true].map((value) => (
            <button
              key={String(value)}
              type="button"
              aria-pressed={split === value}
              onClick={() => change(value)}
            >
              {value ? "In & out" : "Net change"}
            </button>
          ))}
        </fieldset>
        <fieldset className="net-switch" aria-label="Period">
          {[7, 30].map((n) => (
            <button
              key={n}
              type="button"
              aria-pressed={range === n}
              onClick={() => {
                setRange(n);
                select(undefined);
              }}
            >
              {n} days
            </button>
          ))}
        </fieldset>
      </div>
      <div className="chart-reading" aria-live="polite">
        <div>
          <time dateTime={current.date}>{date.format(new Date(current.date))} UTC</time>
          <strong data-down={net(current) < 0}>
            {signed.format(net(current))} <small>ZEC net</small>
          </strong>
        </div>
        <div>
          <span>
            <ArrowDownLeft size={17} />
            Shielded
          </span>
          <b>{money.format(current.incoming)} ZEC</b>
        </div>
        <div>
          <span>
            <ArrowUpRight size={17} />
            Unshielded
          </span>
          <b>{money.format(current.outgoing)} ZEC</b>
        </div>
        <div className="day-step">
          <button
            type="button"
            aria-label="Previous day"
            disabled={position === 0}
            onClick={() => select(rows[position - 1]?.date)}
          >
            <ChevronLeft size={17} />
          </button>
          <button
            type="button"
            aria-label="Next day"
            disabled={position === rows.length - 1}
            onClick={() => select(rows[position + 1]?.date)}
          >
            <ChevronRight size={17} />
          </button>
        </div>
      </div>
      <div className="net-plot">
        <div className="net-scale" aria-hidden="true">
          {[1, 0.5, 0, -0.5, -1].map((n) => (
            <span key={n}>{short.format(n * ceiling)}</span>
          ))}
        </div>
        <fieldset className="net-bars" aria-label="Daily shielded flows" ref={group}>
          {rows.map((row, i) => {
            const active = row.date === current.date;
            const value = net(row);
            return (
              <button
                key={row.date}
                type="button"
                aria-pressed={active}
                tabIndex={active ? 0 : -1}
                aria-label={`${row.date}, ${money.format(row.incoming)} ZEC shielded, ${money.format(row.outgoing)} ZEC unshielded, ${signed.format(value)} ZEC net`}
                onPointerEnter={(event) => {
                  if (event.pointerType === "mouse") select(row.date);
                }}
                onFocus={() => select(row.date)}
                onClick={() => select(row.date)}
                onKeyDown={(event) => {
                  const dest = {
                    ArrowLeft: i - 1,
                    ArrowRight: i + 1,
                    Home: 0,
                    End: rows.length - 1,
                  }[event.key];
                  if (dest !== undefined) {
                    event.preventDefault();
                    focus(dest);
                  }
                }}
              >
                <i style={{ height: ratio(split ? row.incoming : Math.max(value, 0)) }} />
                <i style={{ height: ratio(split ? row.outgoing : Math.min(value, 0)) }} />
                {value === 0 && !split && <span />}
              </button>
            );
          })}
        </fieldset>
        <div className="net-axis" aria-hidden="true">
          {[...new Set([0, Math.floor((rows.length - 1) / 2), rows.length - 1])].map((i) => (
            <span key={i}>{date.format(new Date(rows[i]?.date ?? current.date))}</span>
          ))}
        </div>
      </div>
      <p className="net-caption">
        {split
          ? "Incoming ZEC appears above zero. Outgoing ZEC appears below it."
          : "Positive bars show more ZEC moving into shielded pools than out. Negative bars show the reverse."}{" "}
        {rows.length} reported days, excluding today. Select a bar to see its figures.
      </p>
    </div>
  );
}

function Pools({ data }: { data: Snapshot }) {
  const total = data.shielded;
  let offset = 0;
  return (
    <div className="pool-layout">
      <div className="pool-wheel">
        <svg viewBox="0 0 240 240" aria-hidden="true" fill="none">
          <circle r="100" cx="120" cy="120" stroke="#262629" strokeWidth="14" />
          <circle r="85" cx="120" cy="120" stroke="#404044" strokeDasharray="1 4" />
          {poolNames.map((pool, i) => {
            const pct = total ? (100 * data.pools[pool]) / total : 0;
            const start = offset;
            offset += pct;
            return (
              <circle
                key={pool}
                cx="120"
                cy="120"
                r="100"
                pathLength="100"
                stroke={color[i]}
                strokeWidth="14"
                strokeDasharray={`${pct} ${100 - pct}`}
                strokeDashoffset={-start}
                transform="rotate(-90 120 120)"
              />
            );
          })}
        </svg>
        <div>
          <b>{short.format(total)}</b>
          <span>Shielded ZEC</span>
        </div>
      </div>
      <div>
        <table className="net-table">
          <caption className="sr-only">Balances and change in the last 24 hours in ZEC</caption>
          <thead>
            <tr>
              <th scope="col">Pool</th>
              <th scope="col">Balance · ZEC</th>
              <th scope="col">24h change</th>
            </tr>
          </thead>
          <tbody>
            {poolNames.map((pool, i) => {
              const delta = data.deltas[pool];
              return (
                <tr key={pool}>
                  <th scope="row">
                    <i style={{ background: color[i] }} />
                    {poolLabel[pool]}
                  </th>
                  <td>{money.format(data.pools[pool])}</td>
                  <td
                    data-direction={
                      delta === null || delta === 0 ? "even" : delta > 0 ? "up" : "down"
                    }
                  >
                    {delta === null ? "—" : signed.format(delta)}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        <p className="net-caption">
          {money.format(total)} of {money.format(data.total)} ZEC are held in shielded pools. Pool
          balances can change when funds move between pools.
        </p>
      </div>
    </div>
  );
}

function Blocks({ blocks }: { blocks: Snapshot["blocks"] }) {
  const [expanded, setExpanded] = useState(false);
  if (!blocks.length)
    return <p className="network-quiet">Recent blocks are unavailable for this snapshot.</p>;
  return (
    <>
      <table className="net-table block-list">
        <caption className="sr-only">Recent mainnet blocks, newest height first</caption>
        <thead>
          <tr>
            <th scope="col">Height</th>
            <th scope="col">Time · UTC</th>
            <th scope="col">Transactions</th>
            <th scope="col">Size · kB</th>
          </tr>
        </thead>
        <tbody>
          {blocks.slice(0, expanded ? blocks.length : 5).map((b) => (
            <tr key={b.height}>
              <th scope="row">
                <Box size={17} />
                {count.format(b.height)}
              </th>
              <td>
                <time dateTime={new Date(b.time).toISOString()}>{clock.format(b.time)}</time>
              </td>
              <td>{display(b.transactions)}</td>
              <td>{b.bytes === null ? "—" : money.format(b.bytes / 1000)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {blocks.length > 5 && (
        <Button
          variant="outline"
          aria-expanded={expanded}
          className="more-blocks"
          onClick={() => setExpanded(!expanded)}
        >
          {expanded ? (
            <>
              Show fewer blocks <ChevronUp size={17} />
            </>
          ) : (
            <>
              Show all {blocks.length} blocks <ChevronDown size={17} />
            </>
          )}
        </Button>
      )}
    </>
  );
}

// The first snapshot expands several sections above deep links. Restore the
// destination once, unless the visitor has already begun scrolling elsewhere.
function useInitialSection(ready: boolean) {
  const moved = useRef(false);
  useLayoutEffect(() => {
    if (ready) {
      const id = location.hash.slice(1);
      if (!moved.current && ["flows", "pools", "upgrades", "blocks", "sources"].includes(id)) {
        document.getElementById(id)?.scrollIntoView({ behavior: "instant" });
      }
      return;
    }
    const release = () => {
      moved.current = true;
    };
    const events = ["wheel", "keydown", "touchmove", "pointerdown"];
    for (const event of events) window.addEventListener(event, release, { passive: true });
    return () => {
      for (const event of events) window.removeEventListener(event, release);
    };
  }, [ready]);
}

export function NetworkDashboard() {
  const {
    snapshot: data,
    tip,
    status,
    paused,
    toggle,
    refresh,
    failed,
    loading,
  } = useNetworkFeed();
  useInitialSection(!!data);
  return (
    <div className="landing network-page" id="network-top">
      <a href="#overview" className="skip-link">
        Skip to content
      </a>
      <ToolHeader current="network">
        <a href="#flows">Flows</a>
        <a href="#pools">Pools</a>
        <a href="#upgrades">Upgrades</a>
        <a href="#blocks">Blocks</a>
        <a href="#sources">Data & privacy</a>
      </ToolHeader>
      <main className="home-width" id="overview">
        <section className="home-hero" aria-labelledby="net-title">
          <div className="hero-message">
            <div className="net-status">
              <span role="status" data-state={status}>
                <i />
                {status}
              </span>
              <span>Zcash mainnet</span>
            </div>
            <h1 className="ts-title" id="net-title">
              Zcash <span>network.</span>
            </h1>
            <p>Follow new blocks and see how much ZEC moves into and out of shielded pools.</p>
            <div className="height-row">
              <div>
                <span>
                  <Layers3 size={18} />
                  Block height
                </span>
                <strong data-testid="height">{display(data?.height)}</strong>
              </div>
              <div className="feed-controls">
                <Button variant="outline" onClick={toggle}>
                  {paused ? <Play size={16} /> : <Pause size={16} />}
                  {paused ? "Resume updates" : "Pause updates"}
                </Button>
                <Button
                  variant="outline"
                  size="icon"
                  aria-label="Refresh data"
                  title="Refresh data"
                  disabled={loading}
                  onClick={() => void refresh()}
                >
                  <RefreshCw size={17} />
                </Button>
              </div>
            </div>
            <div className="net-time">
              {data ? (
                <time dateTime={new Date(data.observedAt).toISOString()}>
                  Updated {date.format(data.observedAt)} · {clock.format(data.observedAt)} UTC
                </time>
              ) : loading ? (
                "Checking the public snapshot…"
              ) : (
                "No public snapshot available."
              )}
            </div>
          </div>
          <HeroArt model="network">
            <Still />
          </HeroArt>
        </section>
        {(paused || failed || status === "Delayed") && (
          <div className="net-notice" role="status">
            {failed
              ? data
                ? "Refresh failed. Showing the last good snapshot."
                : "Network data is unavailable. Try refreshing in a moment."
              : paused
                ? "Automatic updates are paused. Refresh once or resume to follow the network."
                : "This snapshot may be out of date. The last reported values are shown until fresh data arrives."}
          </div>
        )}
        <dl className="network-stats">
          <div>
            <dt>
              <ShieldCheck />
              Shielded supply
            </dt>
            <dd>{data ? fraction(data) : "—"}</dd>
          </div>
          <div>
            <dt>
              <Activity />
              Transactions · 24h
            </dt>
            <dd>{display(data?.transactions24h)}</dd>
          </div>
          <div>
            <dt>
              <Boxes />
              Blocks · 24h
            </dt>
            <dd>{display(data?.blocks24h)}</dd>
          </div>
          <div>
            <dt>
              <Clock3 />
              Pending transactions
            </dt>
            <dd>{display(data?.pending)}</dd>
          </div>
        </dl>
        <section className="net-section" id="flows">
          <div className="net-intro">
            <h2>Shielded flows.</h2>
            <p>How much ZEC entered and left shielded pools each day, across the whole network.</p>
          </div>
          {data ? (
            <Flows days={data.days} />
          ) : (
            <p className="network-quiet">
              {loading ? "Loading daily flows…" : "No flow data to display."}
            </p>
          )}
        </section>
        <section className="net-section" id="pools">
          <div className="net-intro">
            <h2>Where shielded ZEC sits.</h2>
            <p>
              Each pool holds shielded funds. Its total balance is public. Individual shielded
              addresses stay private on the blockchain.
            </p>
          </div>
          {data ? (
            <Pools data={data} />
          ) : (
            <p className="network-quiet">
              {loading ? "Loading balances…" : "No balances to display."}
            </p>
          )}
        </section>
        <Upgrades data={data} tip={tip} />
        <section className="net-section" id="blocks">
          <div className="net-intro">
            <h2>Recent blocks.</h2>
            <p>
              Each block adds a group of transactions to the chain. Block height is its position in
              that sequence.
            </p>
          </div>
          {data ? (
            <Blocks blocks={data.blocks} />
          ) : (
            <p className="network-quiet">
              {loading ? "Loading blocks…" : "No block data to display."}
            </p>
          )}
        </section>
        <section className="net-section net-source" id="sources">
          <div>
            <h2>
              Public data.
              <br />
              <span>Private checks.</span>
            </h2>
            <a className="home-text-link" href="/privacy/">
              Privacy center <ArrowUpRight size={17} />
            </a>
          </div>
          <div>
            <h3>How updates work</h3>
            <p>
              The live server checks ZecStats.org about every two minutes. This page checks the
              shared snapshot every minute while visible. Pause updates to stop those requests. Your
              simulator and inspector work separately.
            </p>
            <p>
              The site host can see your IP and request times. The data provider sees the server’s
              IP. If you run the live server yourself, that can be your own public IP.
            </p>
            <h3>Reading the figures</h3>
            <p>
              Height uses the newest block reported across the summary and block list. Their update
              times can differ. The timestamp shows the older network or pool observation. Data
              marked stale by the source or older than six minutes is labeled delayed.
            </p>
            <p>
              The shielded share measures ZEC held in shielded pools. It can’t tell you how many
              people use them or how private your payment will be.
            </p>
            <p>
              A branch ID identifies a set of network rules. We compare the provider’s node reading
              at its own block height with the published upgrades listed here. New upgrades require
              a review. A match can’t verify the chain or your wallet. ZIP links open the Zcash
              specifications on an external site.
            </p>
            <p>
              Figures and charts adapted from{" "}
              <a href="https://zecstats.org/api" rel="noopener noreferrer" target="_blank">
                ZecStats.org
              </a>{" "}
              under{" "}
              <a
                href="https://creativecommons.org/licenses/by/4.0/"
                target="_blank"
                rel="noopener noreferrer"
              >
                CC BY 4.0
              </a>
              . Both links open external sites.
            </p>
          </div>
        </section>
      </main>
      <footer className="home-footer home-width">
        <a href="/" aria-label="QuantumLens home page">
          <Brand />
        </a>
        <span>Privacy Matters.</span>
        <a href="/wallet/">Wallet analysis</a>
        <a href="/readiness/">Wallet readiness</a>
        <a href="#network-top">
          Back to top <ArrowUp size={16} />
        </a>
      </footer>
    </div>
  );
}
