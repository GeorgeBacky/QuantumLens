"use client";

import type { Check, WalletChecks } from "@quantumlens/core";
import {
  ArrowDown,
  ArrowDownUp,
  ArrowUp,
  ArrowUpRight,
  CodeXml,
  Play,
  RotateCcw,
  Wallet,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { walletExample } from "@/generated/wallet-example";
import { analyze, type WalletOrderRow } from "@/lib/analysis";
import { useHydrated } from "@/lib/use-hydrated";
import { Brand } from "./brand";
import { ProposalLab } from "./proposal";
import { ToolHeader } from "./tool-header";
import { Button } from "./ui/button";
import { NativeSelect } from "./ui/input";

const fields = {
  synced: "Sync complete",
  nu8: "NU8 support",
  ironwood: "Ironwood payments",
  pqReceive: "Receive PQ transparent payments",
};
const blank: WalletChecks = { synced: null, nu8: null, ironwood: null, pqReceive: null };
const hints: Record<keyof WalletChecks, string> = {
  synced: "Has your wallet caught up to the latest block?",
  nu8: "Does your version support Zcash network upgrade 8?",
  ironwood: "Can it send shielded ZEC using the Ironwood pool?",
  pqReceive: "Can it generate a post-quantum transparent address? The amount is still public.",
};
const advice: Record<Check, string> = {
  sync: "Check whether your wallet has finished syncing before relying on its preview.",
  checkUpgrade: "Confirm NU8 support in the official release notes for your wallet.",
  checkShielded: "Check whether your wallet supports shielded payments in Ironwood.",
  checkPq:
    "Check receiving support if you need a PQ transparent address. Sending and receiving are separate features.",
};
function nextStep(issue: Check, checks: WalletChecks) {
  if (issue === "sync" && checks.synced === false)
    return "Wait for sync to finish before relying on your wallet’s payment preview.";
  if (issue === "checkUpgrade" && checks.nu8 === false)
    return "You marked NU8 as unsupported. Check for an update from your wallet publisher.";
  if (issue === "checkShielded" && checks.ironwood === false)
    return "You marked Ironwood as unsupported. Ask your wallet provider which shielded options are available.";
  if (issue === "checkPq" && checks.pqReceive === false)
    return "You marked receiving as unsupported. Being able to send to a PQ address does not mean you can create one.";
  return advice[issue];
}
const registry = [
  ["Zodl", "3.23.0", "Supported for seed accounts"],
  ["Zingo PC & Android", "3.1.1", "Send only"],
  ["Zkool", "6.40.1", "Supported"],
  ["Noir", "2.3.0", "Supported"],
  ["Keystone", "4.0.6", "Not yet supported"],
];
const sdk = [
  [
    "inspectAddress",
    "Read the network, receiver types and metadata flag. A valid encoding cannot prove ownership.",
  ],
  [
    "inspectPaymentOptions",
    "Compare hypothetical payment types. Check limitation and restrictedSources before displaying an option.",
  ],
  ["simulateTransaction", "Preview one simple payment assuming a single pool on shielded routes."],
  [
    "simulateMigration",
    "Model a transfer into Ironwood using fictional ZEC values and an assumed action count. Check the result kind before showing balances.",
  ],
  [
    "assessProposal",
    "Evaluate inputs, recipients and change for one proposed mainnet transaction. Handle partial and restricted results explicitly.",
  ],
  ["checkReadiness", "List checks for sync, upgrade and payment support using the user’s answers."],
  [
    "createProposalPreview",
    "Discard the previous review as soon as the wallet starts an edit. Ignore delayed replies, including retries with the same pools.",
  ],
  [
    "createWalletPreview",
    "Match indexed payments to the wallet’s display order. Read the recipients from the ready assessment.",
  ],
  [
    "assessWallet",
    "Review mainnet pool flags and sync status. Only confirmed sources can produce payment examples.",
  ],
  ["encodeWalletSummary", "Build a version 1 summary inside the wallet. Supply flags only."],
  ["parseWalletSummary", "Validate a QuantumLens summary locally. Invalid files return null."],
];
function go(id: string) {
  const el = document.getElementById(id);
  el?.focus({ preventScroll: true });
  el?.scrollIntoView({ block: "start" });
}
function Checklist() {
  const ready = useHydrated();
  const [checks, set] = useState(blank);
  const [result, respond] = useState<{ input: WalletChecks; issues: Check[] | null }>();
  useEffect(
    () =>
      analyze({ type: "wallet", checks }, (r) =>
        respond({ input: checks, issues: r.type === "checks" ? r.issues : null }),
      ),
    [checks],
  );
  const issues = result?.input === checks ? result.issues : undefined;
  return (
    <div className="lab resource-check">
      <form className="lab-form" autoComplete="off" onSubmit={(event) => event.preventDefault()}>
        <h3>
          <Wallet size={21} />
          Your wallet
        </h3>
        {(Object.keys(fields) as (keyof WalletChecks)[]).map((k) => (
          <div className="check-item" key={k}>
            <div>
              <label htmlFor={`wallet-check-${k}`}>{fields[k]}</label>
              <small id={`hint-${k}`}>{hints[k]}</small>
            </div>
            <NativeSelect
              disabled={!ready}
              className="h-auto"
              id={`wallet-check-${k}`}
              aria-describedby={`hint-${k}`}
              autoComplete="off"
              value={checks[k] === null ? "unknown" : checks[k] ? "yes" : "no"}
              onChange={(event) => {
                const choice = event.target.value;
                set({ ...checks, [k]: choice === "unknown" ? null : choice === "yes" });
              }}
            >
              <option value="unknown">I don’t know</option>
              <option value="yes">Yes</option>
              <option value="no">No</option>
            </NativeSelect>
          </div>
        ))}
        <div className="mt-4 flex flex-wrap items-center gap-x-5 gap-y-1">
          <Button className="check-jump" onClick={() => go("check-next")}>
            View next steps <ArrowDown size={16} aria-hidden="true" />
          </Button>
          <Button variant="link" onClick={() => set(blank)}>
            <RotateCcw size={15} /> Reset checks
          </Button>
        </div>
      </form>
      <section id="check-next" tabIndex={-1} aria-labelledby="check-heading" className="lab-output">
        <h3 id="check-heading">What to check next</h3>
        <div role="status" aria-atomic="true">
          {issues === undefined ? (
            <p>Checking…</p>
          ) : issues === null ? (
            <p>Local check unavailable.</p>
          ) : issues.length ? (
            <ul className="check-steps">
              {issues.map((key) => (
                <li key={key}>{nextStep(key, checks)}</li>
              ))}
            </ul>
          ) : (
            <p>You’ve confirmed all four items. Review the final payment details in your wallet.</p>
          )}
        </div>
        <p>
          {issues?.includes("sync") && "The remaining checks appear once you confirm sync. "}
          These checks use your answers only. They can’t verify your wallet, balances or security.
        </p>
        <Button variant="link" className="mt-3" onClick={() => go("resource-1")}>
          See wallet compatibility <ArrowDown size={16} aria-hidden="true" />
        </Button>
      </section>
    </div>
  );
}

function OrderedRecipients({ first }: { first: 9 | 2 }) {
  const [rows, setRows] = useState<WalletOrderRow[] | null>();
  useEffect(
    () =>
      analyze({ type: "walletOrder", first }, (result) =>
        setRows(result.type === "walletOrder" ? result.rows : null),
      ),
    [first],
  );
  if (rows === undefined) return <p>Checking address visibility…</p>;
  if (rows === null)
    return <p>Example unavailable. Check that your browser can run local workers.</p>;
  return (
    <ol className="mt-5 divide-y divide-border border-y border-border text-base">
      {rows.map(({ index, address }) => (
        <li key={index} className="flex flex-wrap items-center justify-between gap-2 py-4">
          <span>
            Payment {index} · {index === 9 ? "Ironwood" : "Transparent"}
          </span>
          <strong className={address === "hidden" ? "text-link" : "text-foreground"}>
            {address === "hidden" ? "Hidden" : "Public"}
          </strong>
        </li>
      ))}
    </ol>
  );
}

function WalletOrder() {
  const ready = useHydrated();
  const [first, setFirst] = useState<9 | 2>(9);
  return (
    <section id="wallet-order" className="resource-spread" aria-label="Wallet display order">
      <div>
        <h2>Which recipient comes first?</h2>
        <p>
          This fictional proposal lists payment 2 before payment 9. The wallet can show them in
          either order. Swap the rows to see how <code>createWalletPreview()</code> keeps each
          address label with the right recipient.
        </p>
        <Button
          className="mt-6"
          disabled={!ready}
          aria-controls="ordered-recipients"
          onClick={() => setFirst(first === 9 ? 2 : 9)}
        >
          <ArrowDownUp size={16} aria-hidden="true" /> Swap display order
        </Button>
      </div>
      <div>
        <h3>Recipient address visibility</h3>
        <div id="ordered-recipients" role="status" aria-atomic="true">
          {/* Remount to drop old rows immediately and dispose of the previous worker. */}
          <OrderedRecipients key={first} first={first} />
        </div>
      </div>
    </section>
  );
}

function DelayedReply() {
  const [phase, setPhase] = useState<
    "idle" | "running" | "error" | { previous: string; current: string }
  >("idle");
  const cancel = useRef<() => void>(undefined);
  useEffect(() => () => cancel.current?.(), []);
  function run() {
    cancel.current?.();
    setPhase("running");
    cancel.current = analyze({ type: "previewRace" }, (reply) => {
      setPhase(reply.type === "previewRace" ? reply : "error");
    });
  }
  return (
    <section id="delayed-reply" className="resource-spread" aria-label="Delayed wallet reply">
      <div>
        <h2>Which reply wins?</h2>
        <p>
          The wallet switches from an Ironwood recipient to a transparent one before the first check
          finishes. The result for the old draft arrives last.
        </p>
        <p>Run both checks locally with fictional inputs. No wallet connects.</p>
        <Button
          className="mt-6"
          onClick={phase === "running" ? undefined : run}
          aria-disabled={phase === "running"}
        >
          <Play size={16} aria-hidden="true" />
          {phase === "idle" ? "Run example" : phase === "running" ? "Checking…" : "Run again"}
        </Button>
      </div>
      <div>
        <h3>Amount visibility</h3>
        <div role="status" aria-atomic="true">
          {typeof phase === "object" ? (
            <>
              <ol className="mt-5 divide-y divide-border border-y border-border text-base">
                <li className="flex items-center justify-between gap-4 py-4">
                  <span>First draft · ignored</span>
                  <span className="text-muted-foreground">
                    {phase.previous === "hidden" ? "Hidden" : "Unknown"}
                  </span>
                </li>
                <li className="flex items-center justify-between gap-4 py-4">
                  <span>Current recipient</span>
                  <strong className="text-link">
                    {phase.current === "public" ? "Public" : "Unknown"}
                  </strong>
                </li>
              </ol>
              <p>
                <strong className="text-foreground">Latest review kept.</strong> Anyone can read the
                amount sent to the transparent address.
              </p>
            </>
          ) : (
            <p>
              {phase === "idle"
                ? "Run the example to see which result the wallet can show."
                : phase === "running"
                  ? "Waiting for both reviews…"
                  : "Example unavailable. Check that your browser can run local workers."}
            </p>
          )}
        </div>
      </div>
    </section>
  );
}

export function Resources({
  developer,
  openAnalysis,
  openMigration,
  back,
  standalone,
  returning,
}: {
  developer: boolean;
  openAnalysis: () => void;
  openMigration: () => void;
  back: () => void;
  standalone: boolean;
  returning: boolean;
}) {
  const links = developer
    ? ["Playground", "API reference", "Integration"]
    : ["Wallet check", "Compatibility", "Migration"];
  return (
    <div className="landing tool-page resources" id="resource-top" tabIndex={-1}>
      <button type="button" className="skip-link" onClick={() => go("resource-title")}>
        Skip to content
      </button>
      <ToolHeader back={back} returning={returning} standalone={standalone}>
        {links.map((title, i) => (
          <button type="button" key={title} onClick={() => go(`resource-${i}`)}>
            {title}
          </button>
        ))}
      </ToolHeader>
      <main className="home-width">
        <div className="resource-intro">
          <div>
            <div className="pc-name">
              {developer ? (
                <>
                  <CodeXml size={18} /> Developer SDK
                </>
              ) : (
                <>
                  <Wallet size={18} /> No wallet connection
                </>
              )}
            </div>
            <h1 className="ts-title" tabIndex={-1} id="resource-title">
              {developer ? "Privacy checks" : "Wallet"}
              <br />
              <span>{developer ? "for developers." : "readiness."}</span>
            </h1>
          </div>
          <div>
            <p>
              {developer
                ? "Edit a sample payment and see what the SDK tells your wallet before you sign."
                : "Answer four questions about your wallet to see what to check before you send ZEC. Choose “I don’t know” if you’re unsure."}
            </p>
            <Button className="ts-button mt-6" size="lg" onClick={() => go("resource-0")}>
              {developer ? "Try the SDK" : "Check my wallet"}
              <ArrowDown size={17} />
            </Button>
          </div>
        </div>
        <div id="resource-0" tabIndex={-1}>
          {developer ? <ProposalLab developer /> : <Checklist />}
        </div>
        <button type="button" className="lab-link" onClick={openAnalysis}>
          Analyze wallet pools <ArrowUpRight size={16} />
        </button>
        <section className="resource-spread" id="resource-1" tabIndex={-1}>
          <div>
            <h2>{developer ? "SDK reference." : "Wallet compatibility."}</h2>
            <p>
              {developer
                ? "The TypeScript package includes the Rust engine compiled to WebAssembly. This build is a local preview."
                : "Post-quantum transparent support by release, as reported on 22 December 2026. Other platforms and versions may differ."}
            </p>
            {!developer && (
              <p>
                These signatures change how spending is authorized. The addresses and amounts remain
                public.
              </p>
            )}
          </div>
          {developer ? (
            <dl>
              {sdk.map(([name, detail]) => (
                <div key={name}>
                  <dt>
                    <code>{name}()</code>
                  </dt>
                  <dd>{detail}</dd>
                </div>
              ))}
            </dl>
          ) : (
            <div>
              <table className="lab-table">
                <thead>
                  <tr>
                    <th>Wallet</th>
                    <th>Version</th>
                    <th>PQ transparent</th>
                  </tr>
                </thead>
                <tbody>
                  {registry.map(([wallet, version, status]) => (
                    <tr key={wallet}>
                      <th scope="row">{wallet}</th>
                      <td>{version}</td>
                      <td>{status}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <p>
                Check your exact version with its publisher. This community snapshot is bundled with
                the app and never refreshes in the background.
              </p>
            </div>
          )}
        </section>
        {developer ? (
          <section className="resource-spread" id="resource-2" tabIndex={-1}>
            <div>
              <h2>Before signing.</h2>
              <p>
                Run the SDK in your wallet. Keep the full transaction, addresses, keys and amounts
                inside the wallet.
              </p>
            </div>
            <div>
              <h3>
                <CodeXml size={21} />
                Run from the repository
              </h3>
              <pre>
                pnpm build{"\n"}pnpm demo:wallet{"\n"}pnpm demo:preview
              </pre>
              <p>
                Pass only input types, selected destination pools and change types. Use “unknown”
                for missing information. An empty change list means there is no change.
              </p>
              <p>
                Refresh the check whenever the proposal changes. For multiple steps, flag the limits
                of each result. A visibility report cannot authorize a transaction.
              </p>
              <p>
                On a restricted route, ask the wallet to review the proposal. On partial results,
                keep the uncertainty visible.
              </p>
              <pre>{`const preview = createProposalPreview()
// Call edit before rebuilding each proposal.
const review = preview.edit()
await review({
  inputs: ["ironwood"],
  recipients: ["transparent"],
  change: []
})
const current = preview.state`}</pre>
            </div>
          </section>
        ) : (
          <section id="resource-2" className="resource-migration" tabIndex={-1}>
            <h2>Moving between pools.</h2>
            <p>
              Compare a single Sapling to Ironwood transfer with a payment inside Ironwood. The
              public total entering a pool may give away the amount even when both addresses are
              shielded. This example never moves funds.
            </p>
            <button type="button" className="lab-link" onClick={openMigration}>
              Open migration simulator <ArrowUpRight size={16} />
            </button>
            <ProposalLab />
          </section>
        )}
        {developer && <DelayedReply />}
        {developer && <WalletOrder />}
        {developer && (
          <section className="resource-spread">
            <div>
              <h2>Pool migration.</h2>
              <p>
                Try a fictional transfer with a fee included in the amount leaving Sapling. Use
                decimal strings to preserve every zatoshi. The action count is an assumption and the
                fee in a wallet may differ.
              </p>
              <button type="button" className="lab-link" onClick={openMigration}>
                Open migration simulator <ArrowUpRight size={16} />
              </button>
            </div>
            <div>
              <h3>One example transaction</h3>
              <pre>{`simulateMigration({
  source: "sapling",
  sourceBalance: "1.00",
  ironwoodBalance: "1.50",
  amount: "1.00",
  logicalActions: 4
})`}</pre>
              <p>
                Run <code>pnpm demo:migration</code> to verify the fee and the balances before and
                after the transfer.
              </p>
            </div>
          </section>
        )}
        {developer && (
          <section className="resource-spread">
            <div>
              <h2>Wallet summary.</h2>
              <p>
                A wallet can call assessWallet directly. Use null for any pool it cannot identify.
                If sync is incomplete, the SDK withholds payment examples.
              </p>
              <p>
                For a user-requested export, encode only these flags in a .qlens.json file. Treat it
                as sensitive. The file has no proof of origin or freshness.
              </p>
            </div>
            <div>
              <h3>Example file · v1</h3>
              <pre>{JSON.stringify(walletExample, null, 2)}</pre>
              <p>
                Run <code>pnpm demo:pools</code> to check the file and simulate three examples
                locally.
              </p>
            </div>
          </section>
        )}
        <section className="resource-spread">
          <div>
            <h2>Network rules.</h2>
            <p>
              Mainnet reference for this release. The app does not contact a node to check the
              current chain tip.
            </p>
            {!standalone && (
              <a className="lab-link" href="/network/" rel="noreferrer" target="_blank">
                View network dashboard <ArrowUpRight size={16} />
              </a>
            )}
          </div>
          <div>
            <h3>NU8 · Block 3,685,000</h3>
            <p>
              Activated on 17 December 2026. No new net value can enter Sapling. The old Orchard
              pool has separate spending restrictions. An Orchard receiver can receive in Ironwood.
            </p>
            {!standalone ? (
              <div className="source-list">
                {[
                  [
                    "NU8 announcement",
                    "https://forum.zcashcommunity.com/t/nu8-is-live-post-quantum-signatures-arrive-on-zcash-mainnet/60258/1",
                  ],
                  ["ZIP 219 · Sapling restrictions", "https://zips.z.cash/zip-0219"],
                  ["ZIP 2006 · Orchard restrictions", "https://zips.z.cash/zip-2006"],
                  ["ZIP 316 · Unified Addresses", "https://zips.z.cash/zip-0316"],
                  ["ZIP 317 · Conventional fees", "https://zips.z.cash/zip-0317"],
                  [
                    "Community wallet report",
                    "https://forum.zcashcommunity.com/t/nu8-updates/60063/16",
                  ],
                ].map(([label, url]) => (
                  <a href={url} key={label} target="_blank" rel="noopener noreferrer">
                    {label}
                    <ArrowUpRight size={15} />
                  </a>
                ))}
                <small>These links open external sites.</small>
              </div>
            ) : (
              <p>
                Sources include the Zcash Foundation NU8 announcement, ZIPs 219, 2006, 316, 317 and
                the community NU8 update of 22 December 2026.
              </p>
            )}
          </div>
        </section>
      </main>
      <footer className="home-width home-footer">
        <Brand />
        <span>Privacy Matters.</span>
        <button type="button" onClick={() => go("resource-top")}>
          Back to top <ArrowUp size={16} />
        </button>
      </footer>
    </div>
  );
}
