import type { examples } from "@/generated/examples";

type AddressType = (typeof examples)[keyof typeof examples]["from"];

// Only these synthetic SDK examples can travel between public pages.
export const routes = {
  transparent: { transparent: "publicPayment", shielded: "shielding" },
  shielded: { transparent: "transparent", shielded: "shielded" },
} as const satisfies Record<AddressType, Record<AddressType, keyof typeof examples>>;
