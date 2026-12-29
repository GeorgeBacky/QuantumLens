import Simulator from "@/components/simulator";
import "../tools.css";
export const metadata = {
  title: "Developer SDK | QuantumLens",
  description: "Explore the QuantumLens SDK and preview Zcash payment details before signing.",
};
export default function Page() {
  return <Simulator initialPage="developers" />;
}
