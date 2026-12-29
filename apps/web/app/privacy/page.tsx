import { PrivacyCenter } from "@/components/privacy-center";
import "../landing.css";
import "./privacy.css";

export const metadata = {
  title: "Privacy center | QuantumLens",
  description:
    "See how QuantumLens handles Zcash addresses and payments, try a local check and use the simulator offline.",
};

export default function PrivacyPage() {
  return <PrivacyCenter />;
}
