import Simulator from "@/components/simulator";
import "../tools.css";

export const metadata = {
  title: "How it works | QuantumLens",
  description:
    "Follow a sample Zcash payment, change each address type and learn to read the privacy report.",
};

export default function GuidePage() {
  return <Simulator initialPage="guide" />;
}
