import { mainnetUpgrades } from "@quantumlens/core/upgrades";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { useState } from "react";
import { type Snapshot, utcDay } from "@/lib/network";

const nu8 = mainnetUpgrades.find((upgrade) => upgrade.name === "NU8");
const number = new Intl.NumberFormat("en-US", { maximumFractionDigits: 2 });
const signed = new Intl.NumberFormat("en-US", {
  maximumFractionDigits: 2,
  signDisplay: "exceptZero",
});
const date = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
  year: "numeric",
  timeZone: "UTC",
});
const brief = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });

// The horizontal axis always covers whole calendar days. Leave holes in the
// plot for missing days, including at the edges of the requested window.
function geometry(values: (number | undefined)[]) {
  const available = values.filter((value) => value !== undefined);
  if (!available.length) return null;
  const min = Math.min(...available);
  const max = Math.max(...available);
  const spread = Math.max(max - min, 1);
  const unit = 10 ** Math.floor(Math.log10(spread / 4));
  const step = Math.ceil(spread / 4 / unit) * unit;
  const floor = Math.max(0, Math.floor(min / step) * step - (max === min ? 2 * step : 0));
  const bands = Math.max(4, Math.ceil((max - floor) / step));
  const labels = Array.from({ length: bands + 1 }, (_, i) =>
    number.format(floor + (bands - i) * step),
  );
  const y = (v: number) => 100 - (100 * (v - floor)) / (bands * step);
  const segments: string[][] = [];
  const dots: { index: number; value: number }[] = [];
  values.forEach((value, i) => {
    if (value === undefined) return;
    if (values[i - 1] === undefined) {
      if (values[i + 1] === undefined) {
        dots.push({ index: i, value });
        return;
      }
      segments.push([]);
    }
    segments.at(-1)?.push(`${i},${y(value)}`);
  });
  return { labels, segments, dots, y };
}

export function SaplingHistory({ data }: { data: Snapshot }) {
  const [range, setRange] = useState(30);
  const [selection, select] = useState<number>();
  const last = Math.floor(data.observedAt / utcDay) * utcDay - utcDay;
  const first = last - (range - 1) * utcDay;
  const readings = new Map(data.saplingHistory?.map((row) => [Date.parse(row.date), row.balance]));
  const values = Array.from({ length: range }, (_, i) => readings.get(first + i * utcDay));
  const plot = geometry(values);
  const selected =
    selection !== undefined && selection >= first && selection <= last ? selection : last;
  const index = (selected - first) / utcDay;
  const balance = values[index];
  const previous = readings.get(selected - utcDay);
  const label = balance === undefined ? "No reading" : `${number.format(balance)} ZEC`;
  const event = nu8 && Date.parse(nu8.date);
  const activation =
    event !== undefined && event >= first && event <= last ? (event - first) / utcDay : undefined;
  const x = (n: number) => `${(100 * n) / (range - 1)}%`;
  return (
    <div className="flow-chart sapling-history">
      <div className="chart-toolbar">
        <h3>Sapling balance</h3>
        <fieldset className="net-switch" aria-label="Sapling history period">
          {[30, 90].map((n) => (
            <button
              type="button"
              key={n}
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
      {!plot ? (
        <p className="network-quiet">No daily Sapling observations for this period.</p>
      ) : (
        <>
          <div className="history-reading">
            <div aria-live="polite">
              <time dateTime={new Date(selected).toISOString().slice(0, 10)}>
                {date.format(selected)} UTC
              </time>
              <strong>
                {balance === undefined ? (
                  label
                ) : (
                  <>
                    {number.format(balance)} <small>ZEC</small>
                  </>
                )}
              </strong>
              <span>
                {balance === undefined || previous === undefined
                  ? "Daily change unavailable"
                  : `${signed.format(balance - previous)} ZEC from the previous day`}
              </span>
            </div>
            <div className="day-step">
              <button
                type="button"
                aria-label="Earlier Sapling reading"
                disabled={index === 0}
                onClick={() => select(selected - utcDay)}
              >
                <ChevronLeft size={17} />
              </button>
              <button
                type="button"
                aria-label="Later Sapling reading"
                disabled={index === range - 1}
                onClick={() => select(selected + utcDay)}
              >
                <ChevronRight size={17} />
              </button>
            </div>
          </div>
          <div className="net-plot">
            <div className="net-scale" aria-hidden="true">
              {plot.labels.map((text) => (
                <span key={text}>{text}</span>
              ))}
            </div>
            <div className="history-plot">
              <svg aria-hidden="true" viewBox={`0 0 ${range - 1} 100`} preserveAspectRatio="none">
                <defs>
                  <linearGradient id="sapling-fill" x1="0" x2="0" y1="0" y2="1">
                    <stop stopColor="#69dcb5" stopOpacity=".23" />
                    <stop offset="1" stopColor="#69dcb5" stopOpacity=".015" />
                  </linearGradient>
                </defs>
                {plot.labels.map((text, i) => {
                  const y = (100 * i) / (plot.labels.length - 1);
                  return (
                    <line
                      key={text}
                      y1={y}
                      y2={y}
                      x2={range - 1}
                      stroke="#ffffff1c"
                      vectorEffect="non-scaling-stroke"
                    />
                  );
                })}
                {plot.segments.map((points) => {
                  const start = points[0]?.split(",")[0];
                  const end = points.at(-1)?.split(",")[0];
                  return (
                    <g key={start}>
                      <polygon
                        points={`${start},100 ${points.join(" ")} ${end},100`}
                        fill="url(#sapling-fill)"
                      />
                      <polyline
                        points={points.join(" ")}
                        fill="none"
                        stroke="#85e1bd"
                        strokeWidth="2.5"
                        strokeLinejoin="round"
                        vectorEffect="non-scaling-stroke"
                      />
                    </g>
                  );
                })}
              </svg>
              {plot.dots.map((point) => (
                <i
                  key={point.index}
                  style={{ left: x(point.index), top: `${plot.y(point.value)}%` }}
                />
              ))}
              {activation !== undefined && (
                <div className="activation-day" style={{ left: x(activation) }}>
                  <button
                    type="button"
                    aria-label="Go to NU8 activation day"
                    onClick={() => select(event)}
                    style={{ transform: `translateX(-${x(activation)})` }}
                  >
                    NU8
                  </button>
                </div>
              )}
              <div aria-hidden="true" className="history-line" style={{ left: x(index) }}>
                {balance !== undefined && <i style={{ top: `${plot.y(balance)}%` }} />}
              </div>
              <input
                aria-label="Sapling balance by day"
                type="range"
                min={0}
                max={range - 1}
                value={index}
                autoComplete="off"
                aria-valuetext={`${date.format(selected)}, ${label}`}
                onChange={(ev) => select(first + ev.currentTarget.valueAsNumber * utcDay)}
              />
            </div>
            <div className="net-axis" aria-hidden="true">
              {[first, first + Math.floor(range / 2) * utcDay, last].map((stamp) => (
                <span key={stamp}>{brief.format(stamp)}</span>
              ))}
            </div>
          </div>
          <p className="net-caption">
            Drag across the chart or use the arrow keys to explore daily balances.{" "}
            {activation !== undefined && "The gold line marks the day NU8 took effect. "}
            Gaps mean no reading. Changes in this pool alone can’t tell you where the funds went.
          </p>
          <a className="home-text-link" href="/migration/">
            Try a fictional Sapling transfer
          </a>
        </>
      )}
    </div>
  );
}
