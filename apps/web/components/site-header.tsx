"use client";

import {
  ArrowLeft,
  ArrowRightLeft,
  ArrowUpRight,
  ListChecks,
  Menu,
  ScanLine,
  Wallet,
  X,
} from "lucide-react";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { Brand } from "./brand";
import { Button } from "./ui/button";
import {
  NavigationMenu,
  NavigationMenuContent,
  NavigationMenuItem,
  NavigationMenuLink,
  NavigationMenuList,
  NavigationMenuTrigger,
} from "./ui/navigation-menu";

const tools = [
  {
    page: "inspector",
    title: "Address inspector",
    icon: ScanLine,
    description: "See payment options by address",
  },
  {
    page: "wallet",
    title: "Wallet analysis",
    icon: Wallet,
    description: "Review where your ZEC is held",
  },
  {
    page: "readiness",
    title: "Wallet readiness",
    icon: ListChecks,
    description: "Check sync and wallet support",
  },
  {
    page: "migration",
    title: "Migration simulator",
    icon: ArrowRightLeft,
    description: "See what a transfer reveals",
  },
] as const;
const pages = [
  { page: "guide", title: "How it works" },
  { page: "network", title: "Network" },
  { page: "privacy", title: "Privacy" },
  { page: "developers", title: "Developers" },
] as const;
type Destination = (typeof tools)[number] | (typeof pages)[number];
export type SitePage = "home" | "simulator" | Destination["page"];
type SiteHeaderProps = {
  current: SitePage;
  standalone?: boolean;
  returning?: boolean;
  back?: () => void;
  onNavigate?: (
    page: Exclude<SitePage, "home" | "network" | "simulator">,
    triggerId: string,
  ) => void;
  actions?: ReactNode;
  children?: ReactNode;
};

export function SiteHeader({
  current,
  standalone,
  back,
  returning = Boolean(back),
  onNavigate,
  actions,
  children,
}: SiteHeaderProps) {
  const [mobile, setMobile] = useState<boolean>();
  const [open, setOpen] = useState("");
  const navigation = useRef<HTMLElement>(null);
  const toggle = useRef<HTMLButtonElement>(null);
  const restoreNavigationFocus = useRef(false);
  const ready = mobile !== undefined;
  const expanded = open === "mobile";

  useEffect(() => {
    const isNarrow = () => matchMedia("(max-width: 1030px)").matches;
    let narrow = isNarrow();
    setMobile(narrow);
    function resize() {
      // Firefox and WebKit update existing MediaQueryLists after resize. In Chromium,
      // the hidden control can lose focus before the media-query change event.
      const next = isNarrow();
      if (narrow === next) return;
      narrow = next;
      restoreNavigationFocus.current = Boolean(
        navigation.current?.contains(document.activeElement),
      );
      setMobile(narrow);
      setOpen("");
    }
    window.addEventListener("resize", resize);
    return () => window.removeEventListener("resize", resize);
  }, []);

  useEffect(() => {
    if (!restoreNavigationFocus.current) return;
    restoreNavigationFocus.current = false;
    const trigger = mobile ? toggle.current : document.getElementById("nav-tools");
    trigger?.focus();
  }, [mobile]);

  // Radix handles the desktop disclosure. On small screens the whole list expands inline.
  useEffect(() => {
    if (!expanded) return;
    function dismiss(event: Event) {
      if (event.target instanceof Node && !navigation.current?.contains(event.target)) setOpen("");
    }
    function handleEscape(event: KeyboardEvent) {
      if (event.key !== "Escape") return;
      setOpen("");
      toggle.current?.focus();
    }
    document.addEventListener("pointerdown", dismiss);
    document.addEventListener("focusin", dismiss);
    document.addEventListener("keydown", handleEscape);
    return () => {
      document.removeEventListener("pointerdown", dismiss);
      document.removeEventListener("focusin", dismiss);
      document.removeEventListener("keydown", handleEscape);
    };
  }, [expanded]);

  function destination(item: Destination) {
    const { page, title } = item;
    const id = `nav-${page}`;
    const local = onNavigate && page !== "network";
    const newTab = onNavigate && page === "network";
    const tool = "icon" in item;
    const content = tool ? (
      <>
        <item.icon className="size-5 text-link" strokeWidth={1.7} aria-hidden="true" />
        <span>
          <span className="block font-semibold">{title}</span>
          <span
            id={`${id}-detail`}
            className="mt-0.5 block text-[13px] font-normal text-muted-foreground"
          >
            {item.description}
          </span>
        </span>
      </>
    ) : (
      title
    );
    return (
      <NavigationMenuLink
        asChild
        id={id}
        active={current === page}
        aria-label={local && page === "privacy" ? "Privacy center" : title}
        aria-describedby={tool ? `${id}-detail` : undefined}
        className={tool ? "ql-tool w-full gap-3 p-3 text-left text-foreground" : "ql-primary"}
      >
        {local ? (
          <button type="button" disabled={!ready} onClick={() => onNavigate(page, id)}>
            {content}
          </button>
        ) : (
          <a
            href={`/${page}/`}
            target={newTab ? "_blank" : undefined}
            rel={newTab ? "noopener noreferrer" : undefined}
            title={newTab ? "Opens in a new tab" : undefined}
          >
            {content}
            {newTab && <ArrowUpRight size={14} aria-hidden="true" />}
          </a>
        )}
      </NavigationMenuLink>
    );
  }

  const sections = children && (
    <nav aria-label="On this page" className="ql-sections">
      <span className="ql-caption">On this page</span>
      {children}
    </nav>
  );
  const toolList = (
    <ul className="ql-tools grid grid-cols-2 gap-1">
      {tools.map((item) => (
        <li key={item.page}>{destination(item)}</li>
      ))}
    </ul>
  );
  const launch = (
    <>
      {returning && <ArrowLeft size={17} aria-hidden="true" />}
      <span>
        <span className="ql-verb">{returning ? "Back to " : "Open "}</span>simulator
      </span>
      {!returning && <ArrowUpRight size={17} aria-hidden="true" />}
    </>
  );

  return (
    <header className="ql-header frame relative z-20">
      <div className="ql-bar relative flex items-center justify-between">
        {standalone ? (
          <Brand />
        ) : (
          <a
            className="inline-flex"
            href="/"
            aria-label="QuantumLens home"
            aria-current={current === "home" ? "page" : undefined}
          >
            <Brand />
          </a>
        )}
        <NavigationMenu
          ref={navigation}
          aria-label="Main"
          className="ql-navigation"
          activationMode="manual"
          orientation={mobile ? "vertical" : "horizontal"}
          value={open}
          onValueChange={setOpen}
          onClickCapture={(event) => {
            const target = event.target instanceof Element && event.target.closest("a, button");
            if (!expanded || !target || target === toggle.current) return;
            setOpen("");
            if (target.matches('[aria-current="page"], [target="_blank"]')) toggle.current?.focus();
          }}
        >
          <Button
            ref={toggle}
            id="nav-toggle"
            className="ql-toggle text-foreground"
            variant="ghost"
            size="icon"
            aria-controls="nav-destinations"
            aria-label={expanded ? "Close menu" : "Open menu"}
            aria-expanded={expanded}
            disabled={!ready}
            onClick={() => setOpen(expanded ? "" : "mobile")}
          >
            {expanded ? <X size={23} /> : <Menu size={23} />}
          </Button>
          <div className="ql-destinations" id="nav-destinations" data-expanded={expanded}>
            <NavigationMenuList className="ql-list">
              <NavigationMenuItem value="tools" className="ql-group">
                {mobile ? (
                  <>
                    <span className="ql-caption">Tools</span>
                    {toolList}
                  </>
                ) : (
                  <>
                    <NavigationMenuTrigger
                      id="nav-tools"
                      className="ql-primary"
                      data-selected={tools.some((tool) => tool.page === current)}
                      disabled={!ready}
                    >
                      Tools
                    </NavigationMenuTrigger>
                    <NavigationMenuContent aria-labelledby="nav-tools" className="ql-popover">
                      {toolList}
                    </NavigationMenuContent>
                  </>
                )}
              </NavigationMenuItem>
              {pages.map((item) =>
                standalone && item.page === "network" ? null : (
                  <NavigationMenuItem key={item.page}>{destination(item)}</NavigationMenuItem>
                ),
              )}
            </NavigationMenuList>
            {mobile && sections}
          </div>
        </NavigationMenu>
        <div className="ql-actions flex items-center">
          {actions ??
            (back ? (
              <Button
                className="ql-launch"
                onClick={back}
                disabled={!ready}
                aria-label={returning ? "Back to simulator" : "Open simulator"}
              >
                {launch}
              </Button>
            ) : (
              <Button asChild className="ql-launch">
                <a href="/simulator/" aria-label="Open simulator">
                  {launch}
                </a>
              </Button>
            ))}
        </div>
      </div>
      {!mobile && sections}
    </header>
  );
}
