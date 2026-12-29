import { ArrowRightLeft, ListChecks, ScanLine, Wallet } from "lucide-react";

export const tools = [
  {
    page: "inspector",
    title: "Address inspector",
    task: "Open address inspector",
    icon: ScanLine,
    description: "See how an address can receive ZEC",
  },
  {
    page: "migration",
    title: "Migration simulator",
    task: "Preview a transfer between pools",
    icon: ArrowRightLeft,
    description: "See fees and what the move reveals",
  },
  {
    page: "wallet",
    title: "Wallet analysis",
    task: "Review my balances",
    icon: Wallet,
    description: "See which balances may be public",
  },
  {
    page: "readiness",
    title: "Wallet readiness",
    task: "Check wallet readiness",
    icon: ListChecks,
    description: "Check sync and feature support",
  },
] as const;
