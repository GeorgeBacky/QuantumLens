import Simulator from "@/components/simulator";
import "../tools.css";
export const metadata = {
  title: "Wallet analysis | QuantumLens",
  description:
    "Review Zcash pools locally, see what is public and compare examples without connecting a wallet or sharing balances.",
};
export default function Page() {
  return <Simulator initialPage="wallet" />;
}
