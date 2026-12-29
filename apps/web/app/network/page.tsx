import { NetworkDashboard } from "./dashboard";
import "../landing.css";
import "./network.css";
import "./upgrades.css";

export const metadata = {
  title: "Live Zcash network dashboard | QuantumLens",
  description:
    "Follow Zcash mainnet blocks, network upgrades, Sapling balances and daily shielded flows. No wallet or address required.",
};
export default function NetworkPage() {
  return <NetworkDashboard />;
}
