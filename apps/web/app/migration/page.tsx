import Simulator from "@/components/simulator";
import "../tools.css";

export const metadata = {
  title: "Migration simulator | QuantumLens",
  description:
    "Try a fictional transfer from Sapling or Orchard to Ironwood. Compare the balances, see an illustrative fee and learn which amounts are public.",
};

export default function MigrationPage() {
  return <Simulator initialPage="migration" />;
}
