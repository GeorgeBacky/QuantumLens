import Simulator from "@/components/simulator";
import "../tools.css";

export const metadata = {
  title: "Address inspector | QuantumLens",
  description:
    "Check a public Zcash address on your device. Compare the payment types it accepts and see which details would be visible on the blockchain.",
};

export default function InspectorPage() {
  return <Simulator initialPage="inspector" />;
}
