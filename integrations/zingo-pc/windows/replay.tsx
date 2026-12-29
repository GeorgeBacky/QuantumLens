// Compiled against the prepared desktop checkout. No Electron preload is available in this window.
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
  ToAddrClass,
  TotalBalanceClass,
} from "./src/components/appstate";
import SendConfirmModal from "./src/components/send/components/SendConfirmModal";
import { SnackbarHost } from "./src/components/ui/Snackbar";
import { ContextApp, defaultAppState } from "./src/context/ContextAppState";
import { I18nContext, makeI18n, type Translate } from "./src/i18n/i18n";

ReactModal.setAppElement("#root");
const { samples, index } = window.replay;
const sample = samples[index];
const english = makeI18n();
const translate: Translate = (key, options) =>
  key === "sendscreen.route-wait" ? "Offline replay" : english.t(key, { ...options, locale: "en" });
const info = Object.assign(new InfoClass(), { currencyName: "ZEC" });
const state = {
  ...defaultAppState,
  mixnetView: {
    ...defaultAppState.mixnetView,
    statusKey: "replay",
    sendBlocked: false,
  },
};
const types = sample.case === "mixed" ? ["shielded", "transparent"] : [sample.case];
const rows = types.map((type: string, i: number) =>
  Object.assign(new ToAddrClass(), {
    id: i + 1,
    to:
      type === "transparent"
        ? "tmEXAMPLE0000000000000000DEMOONLY03"
        : "u1EXAMPLE000000000000000000000000000DEMOONLY02",
    amount: type === "transparent" ? 0.25 : 0.05,
    memo: type === "transparent" ? "" : "review fixture",
    memoReplyTo: "",
  }),
);
const sendPageState = Object.assign(new SendPageStateClass(), { toaddrs: rows });
function Trial() {
  const [open, setOpen] = React.useState(location.hash !== "#examples");
  return (
    <I18nContext.Provider
      value={{ language: "en", setLanguage: async () => undefined, t: translate }}
    >
      <MemoryRouter>
        <ContextApp.Provider value={state}>
          {!open && (
            <main>
              <small>Zingo PC · QuantumLens</small>
              <h1>Review a regtest payment</h1>
              <p>
                These are recorded proposals from two local test networks. All addresses are
                fictional. No funds can move here.
              </p>
              <div className="samples">
                {samples.map((item: { branch: string; case: string; fee: number }, i: number) => (
                  <button
                    type="button"
                    key={item.branch + item.case}
                    onClick={() => {
                      location.hash = String(i);
                      location.reload();
                    }}
                  >
                    <strong>{item.branch === "42e13092" ? "NU8" : "NU6.3"}</strong>
                    <span>
                      {item.case === "mixed"
                        ? "Mixed recipients"
                        : item.case === "shielded"
                          ? "Shielded payment"
                          : "Transparent payment"}
                    </span>
                    <small>{item.fee.toLocaleString("en-US")} zat fee</small>
                  </button>
                ))}
              </div>
            </main>
          )}
          <SendConfirmModal
            modalIsOpen={open}
            closeModal={() => setOpen(false)}
            clearToAddrs={() => {}}
            sendPageState={sendPageState}
            totalBalance={new TotalBalanceClass()}
            info={info}
            sendFee={sample.fee / 1e8}
            currencyName="ZEC"
            sendTransaction={() => {
              throw new Error("Replay only");
            }}
          />
        </ContextApp.Provider>
        <SnackbarHost />
      </MemoryRouter>
    </I18nContext.Provider>
  );
}
createRoot(document.getElementById("root")).render(<Trial />);
