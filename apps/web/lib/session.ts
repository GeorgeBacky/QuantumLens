import type { Endpoint, PrivacyReport } from "@quantumlens/core";
import { create } from "zustand";
import { examples } from "@/generated/examples";

export const endpoints = {
  shielded: { label: "Shielded", hint: "Address stays hidden" },
  transparent: { label: "Transparent", hint: "Address is public" },
  pqTransparent: { label: "PQ transparent", hint: "Public address with post-quantum signatures" },
} satisfies Record<Endpoint, { label: string; hint: string }>;
export const choices = Object.keys(endpoints) as Endpoint[];

export type Draft = { from: Endpoint; to: Endpoint; amount: string };
export function draftFrom(report: PrivacyReport): Draft {
  return { from: report.from, to: report.to, amount: report.amount ?? "" };
}
type Session = {
  draft: Draft;
  report: PrivacyReport;
  revision: number;
  isExample: boolean;
  edit: (patch: Partial<Draft>) => void;
  commit: (report: PrivacyReport, isExample?: boolean) => void;
  reset: () => void;
};
export function hasChanges({ draft, report }: Session) {
  return (
    report.from !== draft.from ||
    report.to !== draft.to ||
    (report.amount ?? "") !== draft.amount.trim().replace(",", ".")
  );
}

const initial = {
  draft: draftFrom(examples.transparent),
  report: examples.transparent,
  isExample: true,
};
// Memory only, with no middleware, history, persistence or devtools.
export const useSession = create<Session>((set) => ({
  ...initial,
  revision: 0,
  edit: (patch) => set((s) => ({ draft: { ...s.draft, ...patch } })),
  commit: (report, isExample = false) =>
    set((s) => ({ report, draft: draftFrom(report), isExample, revision: s.revision + 1 })),
  reset: () => set((s) => ({ ...initial, revision: s.revision + 1 })),
}));
