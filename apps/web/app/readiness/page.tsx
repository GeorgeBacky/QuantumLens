import Simulator from "@/components/simulator";
import "../tools.css";
export const metadata = {
  title: "Wallet readiness | QuantumLens",
  description: "Check wallet capabilities and compare shielded pool transfers locally.",
};
export default function Page() {
  return <Simulator initialPage="readiness" />;
}
