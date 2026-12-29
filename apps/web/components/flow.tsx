import type { Endpoint, PrivacyReport } from "@quantumlens/core";
import { Eye, Maximize2, RotateCw, ShieldCheck, X } from "lucide-react";
import { Dialog } from "radix-ui";
import type { CSSProperties } from "react";
import { useEffect, useRef } from "react";
import { mountScene } from "@/lib/scene";
import { endpoints, useSession } from "@/lib/session";
import { Button } from "./ui/button";

type Route = Pick<PrivacyReport, "from" | "to" | "amount">;

export function Coin({ size = 24 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" fill="none" aria-hidden="true">
      <circle cx="16" cy="16" r="15" fill="currentColor" />
      <path
        d="M14.4 5h3.2v3h5v3L14 20.6h8.6V24h-5v3h-3.2v-3h-5v-3L18 11.4H9.4V8h5z"
        fill="#14120d"
      />
    </svg>
  );
}

export function EndpointIcon({ type, size = 20 }: { type: Endpoint; size?: number }) {
  const Icon = type === "shielded" ? ShieldCheck : Eye;
  return <Icon size={size} strokeWidth={1.85} aria-hidden="true" />;
}

function Node({ type, position }: { type: Endpoint; position: "left" | "right" }) {
  return (
    <div className={`flow-node ${position}`} data-endpoint={type}>
      <span className="orb">
        <EndpointIcon type={type} size={29} />
      </span>
      <span className="node-label">
        <small>{position === "left" ? "Sender" : "Recipient"}</small>
        {endpoints[type].label}
      </span>
    </div>
  );
}

// Each strand runs from the selected input to the coin, then fans out
// towards the output. Separate halves keep the endpoints legible on phones.
const strands = Array.from({ length: 25 }, (_, i) => {
  const t = (i - 12) / 12;
  return {
    d: `M0 ${t * 5} C52 ${t * 8 - 9}, 61 ${-59 * t + 11}, 110 ${-29 * t + 5} S170 ${t * 20}, 220 ${t * 2}`,
    key: i,
    opacity: 0.21 + Math.abs(t) * 0.45,
  };
});
function Stream({ side, type }: { side: "left" | "right"; type: Endpoint }) {
  return (
    <svg
      className={`stream ${side}`}
      data-endpoint={type}
      viewBox="0 -58 220 116"
      preserveAspectRatio="none"
      fill="none"
      aria-hidden="true"
    >
      <g stroke="currentColor">
        {strands.map(({ key, d, opacity }) => (
          <path key={key} d={d} strokeWidth={key % 6 === 0 ? 1.2 : 0.75} opacity={opacity} />
        ))}
        <path
          d={strands[7]?.d}
          className="spark"
          strokeWidth="2"
          strokeDasharray="3 225"
          strokeLinecap="round"
        />
        <path
          d={strands[21]?.d}
          className="spark spark-delay"
          strokeWidth="2"
          strokeDasharray="2 220"
          strokeLinecap="round"
        />
      </g>
      <g fill="currentColor" className="particles">
        {[
          [31, -11, 1.5],
          [46, 13, 1.2],
          [63, -27, 1],
          [85, 32, 1.7],
          [112, -23, 1.5],
          [133, 14, 1.35],
          [163, -16, 1.2],
          [191, 7, 1.7],
        ].map(([x, y, r]) => (
          <circle key={x} cx={x} cy={y} r={r} />
        ))}
      </g>
    </svg>
  );
}
export function PaymentFlow({
  report,
  pending,
  controller,
}: {
  report: Route;
  pending?: boolean;
  controller?: React.RefObject<ReturnType<typeof mountScene>>;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const internal = useRef<ReturnType<typeof mountScene>>(undefined);
  const scene = controller ?? internal;
  const revision = useSession((state) => state.revision);
  const left = report.from;
  const right = report.to;
  useEffect(() => {
    const element = canvas.current;
    if (!element) return;
    // Load the renderer with the page. A late chunk request must never be
    // needed for a draft change or for switching tools while offline.
    const render = () => {
      try {
        scene.current?.dispose();
        scene.current = mountScene(element, left === "shielded", right === "shielded");
      } catch {
        // The entire SVG diagram stays available with WebGL or scripts blocked.
        scene.current = undefined;
        element.parentElement?.removeAttribute("data-renderer");
      }
    };
    let frame = requestAnimationFrame(render);
    const observer = new MutationObserver(() => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(render);
    });
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["data-theme"],
    });
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      scene.current?.dispose();
      scene.current = undefined;
    };
  }, [scene, left, right]);
  useEffect(() => {
    if (!pending && revision > 0) scene.current?.replay();
  }, [scene, revision, pending]);
  const tone = (type: Endpoint) => (type === "shielded" ? "var(--mint)" : "var(--amber)");
  return (
    <div
      className="flow"
      style={{ "--left-tone": tone(report.from), "--right-tone": tone(report.to) } as CSSProperties}
      role="img"
      aria-label={`${pending ? "Draft" : "Simulated"} ${report.amount ? `${report.amount} ZEC ` : ""}payment from ${endpoints[report.from].label} to ${endpoints[report.to].label}`}
    >
      <canvas ref={canvas} />
      <Stream side="left" type={report.from} />
      <Stream side="right" type={report.to} />
      <Node position="left" type={report.from} />
      <div className="flow-node middle">
        <span className="coin-orb">
          <Coin size={36} />
        </span>
        <span className="node-label font-mono" data-long={(report.amount?.length ?? 0) > 8}>
          {pending ? "Draft" : report.amount ? `${report.amount} ZEC` : "ZEC"}
        </span>
      </div>
      <Node position="right" type={report.to} />
    </div>
  );
}

export function Flow({ report, pending }: { report: Route; pending: boolean }) {
  return (
    <div className="flow-wrap">
      <PaymentFlow report={report} pending={pending} />
      <Dialog.Root>
        <Dialog.Trigger asChild>
          <Button
            variant="ghost"
            size="icon"
            aria-label="Expand transaction flow"
            title="Expand transaction flow"
            className="expand"
          >
            <Maximize2 size={15} />
          </Button>
        </Dialog.Trigger>
        <Dialog.Portal>
          <Dialog.Overlay className="overlay" />
          <Dialog.Content className="modal panel theater">
            <Dialog.Title>Transaction flow</Dialog.Title>
            <Dialog.Description>
              {pending ? "Draft" : "Simulated"} payment from {endpoints[report.from].label} to{" "}
              {endpoints[report.to].label}.
            </Dialog.Description>
            <Dialog.Close asChild>
              <Button variant="ghost" size="icon" aria-label="Close dialog" className="close">
                <X size={20} />
              </Button>
            </Dialog.Close>
            <Replay report={report} pending={pending} />
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    </div>
  );
}

function Replay({ report, pending }: { report: Route; pending: boolean }) {
  const controller = useRef<ReturnType<typeof mountScene>>(undefined);
  return (
    <>
      <PaymentFlow report={report} controller={controller} pending={pending} />
      <div className="legend">
        <span data-endpoint="shielded">
          <i />
          Shielded · hidden address
        </span>
        <span data-endpoint="transparent">
          <i />
          Transparent · public address
        </span>
        <Button variant="outline" className="replay" onClick={() => controller.current?.replay()}>
          <RotateCw size={15} />
          Replay
        </Button>
      </div>
    </>
  );
}
