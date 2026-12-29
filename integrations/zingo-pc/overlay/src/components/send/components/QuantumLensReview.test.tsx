import React from "react";
import { render, screen, within } from "@testing-library/react";
import type { PrivacyReview } from "../quantumLens";
import { QuantumLensReview } from "./QuantumLensReview";

const review = {
  status: "modeled",
  scope: "mainnet",
  model: "mainnet-nu8",
  recipients: [
    { address: "hidden", amount: "inferable" },
    { address: "public", amount: "public" },
  ],
  sender: "hidden",
  change: ["hidden", "public"],
  fee: "public",
} satisfies PrivacyReview;

describe("QuantumLensReview", () => {
  it("keeps each payment's address and amount distinct, in confirmation order", () => {
    render(<QuantumLensReview review={review} />);
    const panel = screen.getByRole("region", { name: "QuantumLens Privacy Review" });
    expect(panel).toHaveTextContent(/mainnet.*NU8/i);
    const payments = within(panel).getAllByRole("listitem");
    expect(payments).toHaveLength(2);
    expect(payments[0]).toHaveTextContent(/Payment 1.*address hidden.*amount can be inferred/i);
    expect(payments[1]).toHaveTextContent(/Payment 2.*address public.*amount public/i);
    expect(panel).toHaveTextContent(/sender address hidden/i);
    expect(panel).toHaveTextContent(/change address 1 hidden.*change address 2 public/i);
    expect(panel).toHaveTextContent(/fee public/i);
  });

  it("marks the regtest simulation, partial review and unknown fields without inventing change", () => {
    render(
      <QuantumLensReview
        review={{
          ...review,
          scope: "regtest-simulation",
          status: "partial",
          recipients: [{ address: "unknown", amount: "hidden" }],
          sender: "public",
          fee: "unknown",
          change: [],
        }}
      />,
    );
    const panel = screen.getByRole("region");
    expect(panel).toHaveTextContent(/regtest simulation/i);
    expect(panel).toHaveTextContent(/partial review/i);
    expect(panel).toHaveTextContent(/address unknown.*amount hidden/i);
    expect(panel).toHaveTextContent(/sender address public/i);
    expect(panel).toHaveTextContent(/no change/i);
    expect(panel).toHaveTextContent(/fee unknown/i);
  });

  it("makes every payment in a long batch reachable by keyboard", () => {
    const recipients = Array.from({ length: 40 }, () => review.recipients[0]);
    render(<QuantumLensReview review={{ ...review, recipients }} />);
    const list = screen.getByRole("list", { name: /payment/i });
    expect(list).toHaveAttribute("tabindex", "0");
    expect(within(list).getAllByRole("listitem")).toHaveLength(40);
    expect(list).toHaveTextContent(/Payment 40.*amount can be inferred/i);
  });

  it("replaces previous results immediately when a new review starts or fails", () => {
    const { rerender } = render(<QuantumLensReview review={review} />);
    rerender(<QuantumLensReview review={review} pending />);
    expect(screen.getByRole("status")).toHaveTextContent(/checking/i);
    expect(screen.getByRole("region")).not.toHaveTextContent(/hidden|public|inferred|unavailable/i);
    rerender(<QuantumLensReview review={null} />);
    expect(screen.getByRole("status")).toHaveTextContent(/unavailable.*try again/i);
    expect(screen.queryByRole("list")).not.toBeInTheDocument();
  });

  it("withholds visibility claims for a restricted route", () => {
    render(<QuantumLensReview review={{ ...review, status: "restricted" }} />);
    expect(screen.getByRole("status")).toHaveTextContent(/route.*check/i);
    expect(screen.getByRole("region")).not.toHaveTextContent(/hidden|public|inferred/i);
  });

  it.each<[string, RegExp]>([
    ["inactive-upgrade", /NU8.*active/i],
    ["unsupported-network", /network/i],
    ["size-limit", /too large/i],
    ["unsupported-plan", /plan/i],
    ["invalid-summary", /details/i],
    ["split-memo", /memo.*recipient/i],
    ["synthetic-private-diagnostic", /try again/i],
  ])("explains %s without displaying raw diagnostics", (reason, explanation) => {
    render(<QuantumLensReview review={{ status: "unavailable", reason }} />);
    const notice = screen.getByRole("status");
    expect(notice).toHaveTextContent(/unavailable/i);
    expect(notice).toHaveTextContent(explanation);
    expect(screen.getByRole("region")).not.toHaveTextContent(reason);
  });
});
