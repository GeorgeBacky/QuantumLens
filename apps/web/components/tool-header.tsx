"use client";

import { createContext, type ReactNode, useContext } from "react";
import { SiteHeader, type SitePage } from "./site-header";

export type LocalTool = Exclude<SitePage, "home" | "network" | "simulator">;
type Navigation = {
  current: LocalTool;
  returning: boolean;
  onNavigate: (target: LocalTool, trigger: string) => void;
};

// The public privacy page and dashboard use ordinary document links.
// A private tool shares this provider with the simulator, including in file://.
export const ToolNavigation = createContext<Navigation | null>(null);

export function ToolHeader({
  children,
  standalone,
  back,
  current = "privacy",
  returning,
}: {
  children: ReactNode;
  standalone?: boolean;
  back?: () => void;
  current?: "privacy" | "network";
  returning?: boolean;
}) {
  const navigation = useContext(ToolNavigation);
  return (
    <SiteHeader
      current={navigation?.current ?? current}
      standalone={standalone}
      returning={navigation?.returning ?? returning}
      back={back}
      onNavigate={navigation?.onNavigate}
    >
      {children}
    </SiteHeader>
  );
}
