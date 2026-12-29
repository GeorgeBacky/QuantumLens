// Bundled against the pinned Zingo PC renderer. The disposable fixture
// supplies the only destination and never reads a regular wallet profile.
import React from "react";
import { createRoot } from "react-dom/client";
import ReactModal from "react-modal";
import { MemoryRouter } from "react-router-dom";
import "./src/theme/tokens.css";
import "./src/index.css";
import "./src/components/common/Global.css";
import {
  InfoClass,
  SendPageStateClass,
  ServerChainNameEnum,
  ToAddrClass,
  TotalBalanceClass,
} from "./src/components/appstate";
import SendConfirmModal from "./src/components/send/components/SendConfirmModal";
import { SnackbarHost } from "./src/components/ui/Snackbar";
import { ContextApp, defaultAppState } from "./src/context/ContextAppState";
import { I18nContext, makeI18n, type Translate } from "./src/i18n/i18n";
import RPC from "./src/rpc/rpc";

ReactModal.setAppElement("#root");
const english = makeI18n();
const t: Translate = (key, options) =>
  key === "sendscreen.route-wait"
    ? "NU8 regtest · local only"
    : english.t(key, { ...options, locale: "en" });
const info = Object.assign(new InfoClass(), { currencyName: "ZEC" });
const state = {
  ...defaultAppState,
  currentWallet: {
    id: 1,
    fileName: "disposable",
    chain_name: ServerChainNameEnum.regtestChainName,
  },
  mixnetView: { ...defaultAppState.mixnetView, statusKey: "local", sendBlocked: false },
};
// This trial uses one disposable sender. There are no background timers or
// server selection to restart. Keep the actual stop, poll and reviewed RPC.
const rpc = Object.assign(Object.create(RPC.prototype), { timers: [], configure: async () => {} });
const denialOnly = window.regtest.denialOnly;
const status = {
  available: "Syncing a new test wallet with 110 local blocks…",
  synced: "Comparing the public and shielded proposals…",
  recommended: "Preparing the shielded payment for a new review…",
  reviewed: denialOnly
    ? "Open Windows Hello and cancel the request."
    : "Use Windows Hello to approve this regtest payment.",
  prompt: denialOnly
    ? "Cancel the Windows Security prompt."
    : "Complete the Windows Security prompt on this device.",
  "native-negative": "Checking that both networks are unchanged…",
  "denial-inconclusive":
    "Windows did not return a clear result. Nothing was sent. Close this window.",
  "approval-discarded": "Approval discarded. Signing is disabled. Close this window.",
  verified: "Windows Hello approved. Checking the reviewed payment…",
  denied: "Windows Hello did not approve the request.",
  "no-payment": denialOnly
    ? "No payment was sent. Both chains are unchanged. You can close this window."
    : "No payment was sent. You can try Windows Hello again.",
  unavailable: "Windows Hello is unavailable. No payment was sent.",
  discarded: "Review closed. The payment was not authorized.",
  signing: "Zingo is signing the reviewed shielded payment…",
  submitted: "Submitted to the local NU8 indexer. Waiting for inclusion…",
  mined: "Included in block 111. Checking a new recipient wallet…",
  confirmed: "The recipient recovered 0.25 test ZEC.",
  failed: "The trial stopped. Close the window and check the local report.",
  "check-history": "The result is uncertain. Check the local chain before trying anything else.",
};
function Trial() {
  const [phase, setPhase] = React.useState("available");
  const [form, setForm] = React.useState(null);
  const [open, setOpen] = React.useState(false);
  const [revision, setRevision] = React.useState(0);
  React.useEffect(() => {
    window.regtest.onStage((stage) => {
      setPhase(stage);
      if (denialOnly && ["no-payment", "approval-discarded", "denial-inconclusive"].includes(stage))
        setOpen(false);
      if (["signing", "submitted", "mined", "confirmed", "failed", "check-history"].includes(stage))
        setOpen(false);
    });
    window.regtest.start().then(
      (address) => {
        const row = Object.assign(new ToAddrClass(), {
          id: 1,
          to: address,
          amount: 0.25,
          memo: "",
          memoReplyTo: "",
        });
        setForm(Object.assign(new SendPageStateClass(), { toaddrs: [row] }));
        setOpen(true);
      },
      () => setPhase("failed"),
    );
  }, []);
  const done = phase === "confirmed";
  const busy = ["signing", "submitted", "mined", "verified"].includes(phase);
  return (
    <I18nContext.Provider value={{ language: "en", setLanguage: async () => undefined, t }}>
      <MemoryRouter>
        <ContextApp.Provider value={state}>
          <div className="lab-label">
            ZINGO PC &nbsp; / &nbsp; NU8 REGTEST &nbsp; · &nbsp; TEST FUNDS ONLY
          </div>
          <main className="lab-card">
            <div className="lab-mark">{done ? "✓" : "Q"}</div>
            <small>QUANTUMLENS &nbsp; / &nbsp; WINDOWS HELLO</small>
            <h1>
              {denialOnly
                ? "Cancellation test"
                : done
                  ? "Payment confirmed"
                  : busy
                    ? "Checking the payment"
                    : "Private payment test"}
            </h1>
            <p role="status">{status[phase]}</p>
            {form && (
              <dl>
                <dt>Receiver</dt>
                <dd>Shielded · disposable</dd>
                <dt>Payment</dt>
                <dd>0.25 test ZEC</dd>
                <dt>Network fee</dt>
                <dd>2,000 zats</dd>
                <dt>Network</dt>
                <dd>{done ? "Block 111 · 0 peers" : "Local regtest"}</dd>
              </dl>
            )}
            {phase === "discarded" && !open && (
              <button
                type="button"
                className="lab-review"
                onClick={() => {
                  setRevision((v) => v + 1);
                  setOpen(true);
                }}
              >
                Review again
              </button>
            )}
            <footer>
              {done
                ? "You can close this window."
                : "Only Windows Security can verify your identity. Never enter a PIN in the app."}
            </footer>
          </main>
          {form && open && (
            <SendConfirmModal
              key={revision}
              modalIsOpen={true}
              closeModal={() => setOpen(false)}
              clearToAddrs={() => {}}
              sendPageState={form}
              totalBalance={new TotalBalanceClass()}
              info={info}
              sendFee={0.00002}
              currencyName="ZEC"
              sendTransaction={(payments, review) => rpc.sendReviewedTransaction(payments, review)}
            />
          )}
          {open && (
            <div className="lab-hint">
              {phase === "reviewed"
                ? denialOnly
                  ? "Cancel in Windows Security · Signing is disabled"
                  : "Recommended · Recipient and amount hidden · Confirm opens Windows Hello"
                : status[phase]}
            </div>
          )}
        </ContextApp.Provider>
        <SnackbarHost />
      </MemoryRouter>
    </I18nContext.Provider>
  );
}
createRoot(document.getElementById("root")).render(<Trial />);
