import React from "react";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { ipcRenderer, native } from "../../../electronBridge";
import type { WalletReview } from "../quantumLens";
import { QuantumLensCompare } from "./QuantumLensCompare";

jest.mock("../../../electronBridge");

const send = jest.mocked(native.send);
const original = {
  reviewId: "local-1",
  fee: 10000,
  privacy: {
    status: "modeled",
    model: "mainnet-nu8",
    scope: "mainnet",
    sender: "hidden",
    recipients: [{ address: "public", amount: "public" }],
    change: ["hidden"],
    fee: "public",
  },
} satisfies WalletReview;
const privacy = { ...original.privacy, recipients: [{ address: "hidden", amount: "inferable" }] };
const reply = { decision: "recommended", recommendedIndex: 1, fee: 12000, privacy };
const address = "u1synthetic";
const button = (name: string) => screen.getByRole("button", { name });
const enter = (value: string) => fireEvent.change(screen.getByRole("textbox"), { target: { value } });

function open() {
  const props = { review: original, disabled: false, onBusy: jest.fn(), onEdit: jest.fn() };
  const view = render(<QuantumLensCompare {...props} />);
  fireEvent.click(button("Compare a Unified Address"));
  enter(address);
  return { ...view, props };
}

beforeEach(() => {
  jest.clearAllMocks();
  send.mockReset();
});

afterEach(() => {
  jest.useRealTimers();
  expect(ipcRenderer.invoke).not.toHaveBeenCalled();
  expect(native.confirm).not.toHaveBeenCalled();
});

it("compares locally on request, preserves the original and never hands the address to Edit", async () => {
  send.mockResolvedValue(JSON.stringify(reply));
  const { props } = open();
  expect(props.onBusy).toHaveBeenCalledWith(true);
  expect(screen.getByRole("textbox")).toHaveAttribute("autocomplete", "off");
  expect(screen.getByText(/does not prove ownership/)).toBeInTheDocument();
  expect(send).not.toHaveBeenCalled();
  fireEvent.keyDown(screen.getByRole("textbox"), { key: "Enter" });
  const table = await screen.findByRole("table");
  expect(send).toHaveBeenCalledTimes(1);
  expect(JSON.parse(send.mock.calls[0][0])).toStrictEqual({
    kind: "quantumlens-compare",
    reviewId: original.reviewId,
    address,
  });
  const rows = within(table).getAllByRole("row").slice(1);
  expect(
    rows.map((row) =>
      within(row)
        .getAllByRole("cell")
        .map((cell) => cell.textContent),
    ),
  ).toEqual([
    ["Public", "Hidden"],
    ["Public", "Can be inferred"],
    ["Hidden", "Hidden"],
    ["0 public of 1", "0 public of 1"],
    ["10,000", "12,000"],
  ]);
  expect(screen.getByRole("status")).toHaveTextContent(/reveals less/i);
  expect(props.onEdit).not.toHaveBeenCalled();
  expect(props.onBusy).toHaveBeenCalledTimes(1);
  fireEvent.click(button("Edit payment"));
  expect(props.onEdit).toHaveBeenCalledWith();
  expect(send).toHaveBeenCalledTimes(1);
});

it("clears a successful recommendation when a new review replaces the original", async () => {
  send.mockResolvedValue(JSON.stringify(reply));
  const { props, rerender } = open();
  fireEvent.click(button("Compare"));
  await screen.findByRole("table");
  expect(button("Edit payment")).toBeEnabled();

  const review = { ...original, reviewId: "local-2" };
  rerender(<QuantumLensCompare {...props} review={review} />);
  expect(props.onBusy.mock.calls).toEqual([[true], [false]]);
  fireEvent.click(button("Compare a Unified Address"));
  expect(screen.getByRole("textbox")).toHaveValue("");
  expect(screen.queryByRole("table")).not.toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Edit payment" })).not.toBeInTheDocument();
  expect(button("Compare")).toBeDisabled();
  expect(send).toHaveBeenCalledTimes(1);

  enter(address);
  fireEvent.click(button("Compare"));
  await screen.findByRole("table");
  expect(send).toHaveBeenCalledTimes(2);
  expect(JSON.parse(send.mock.calls[1][0])).toStrictEqual({
    kind: "quantumlens-compare",
    reviewId: review.reviewId,
    address,
  });
  expect(props.onEdit).not.toHaveBeenCalled();
});

it("describes a tradeoff and a partial result without selecting either plan", async () => {
  const alternative = { ...privacy, sender: "public", change: ["public"] };
  send.mockResolvedValueOnce(
    JSON.stringify({ ...reply, decision: "tradeoff", recommendedIndex: null, privacy: alternative }),
  );
  send.mockResolvedValueOnce(
    JSON.stringify({
      ...reply,
      decision: "incomplete",
      recommendedIndex: null,
      privacy: { ...privacy, status: "partial", recipients: [{ address: "hidden", amount: "unknown" }] },
    }),
  );
  const { props } = open();
  fireEvent.click(button("Compare"));
  await screen.findByRole("table");
  expect(screen.getByRole("status")).toHaveTextContent(/exposes more/i);
  enter("u1other");
  expect(screen.queryByRole("table")).not.toBeInTheDocument();
  fireEvent.click(button("Compare"));
  await screen.findByRole("table");
  expect(screen.getByRole("status")).toHaveTextContent(/partial/i);
  expect(screen.getByText("Unknown")).toBeInTheDocument();
  fireEvent.click(button("Keep original"));
  expect(props.onBusy.mock.calls).toEqual([[true], [false]]);
  expect(props.onEdit).not.toHaveBeenCalled();
  fireEvent.click(button("Compare a Unified Address"));
  expect(screen.getByRole("textbox")).toHaveValue("");
  expect(screen.queryByRole("table")).not.toBeInTheDocument();
});

it.each([
  { diagnostic: "private-detail" },
  { recommendedIndex: null },
  { recommendedIndex: 0 },
  { decision: "tie", recommendedIndex: null },
  { decision: "incomplete", recommendedIndex: null },
  { decision: "tradeoff", recommendedIndex: null },
  { fee: 0 },
  { fee: 1.5 },
  { fee: Number.MAX_SAFE_INTEGER },
  { privacy: { ...privacy, scope: "regtest-simulation" } },
  { privacy: { ...privacy, model: "other" } },
  { privacy: { ...privacy, sender: "inferable" } },
  { privacy: { ...privacy, sender: "public", change: [] } },
  { privacy: { ...privacy, change: ["unknown"] } },
  { privacy: { ...privacy, change: ["inferable"] } },
  { privacy: { ...privacy, recipients: [] } },
  { privacy: { ...privacy, recipients: [...privacy.recipients, ...privacy.recipients] } },
  { privacy: { ...privacy, recipients: [{ address: "hidden", amount: "public" }] } },
  { privacy: { ...privacy, recipients: [{ ...privacy.recipients[0], memo: "private-detail" }] } },
  { privacy: { ...privacy, status: "partial" } },
  { privacy: { ...privacy, status: "restricted" }, decision: "insufficient", recommendedIndex: null },
  { privacy: original.privacy },
])("suppresses malformed or inconsistent replies (%#)", async (patch) => {
  send.mockResolvedValue(JSON.stringify({ ...reply, ...patch }));
  const { props } = open();
  fireEvent.click(button("Compare"));
  await screen.findByText(/comparison unavailable/i);
  expect(document.body).not.toHaveTextContent(/private-detail|u1synthetic/);
  expect(screen.queryByRole("table")).not.toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Edit payment" })).not.toBeInTheDocument();
  expect(props.onBusy).toHaveBeenCalledTimes(1);
});

it("never displays exceptions and ignores replies after an edit, even for the same address", async () => {
  let resolve!: (value: string) => void;
  send.mockReturnValueOnce(
    new Promise((done) => {
      resolve = done;
    }),
  );
  send.mockRejectedValueOnce(new Error("private-detail"));
  open();
  fireEvent.click(button("Compare"));
  expect(button("Compare")).toBeDisabled();
  enter("other");
  enter(address);
  expect(button("Keep original")).toBeDisabled();
  expect(button("Compare")).toBeDisabled();
  fireEvent.keyDown(screen.getByRole("textbox"), { key: "Enter" });
  expect(send).toHaveBeenCalledTimes(1);
  await act(async () => resolve(JSON.stringify(reply)));
  expect(screen.queryByRole("table")).not.toBeInTheDocument();
  expect(button("Keep original")).toBeEnabled();
  fireEvent.click(button("Compare"));
  await screen.findByText(/comparison unavailable/i);
  expect(screen.getByRole("status")).toHaveTextContent(/unavailable/i);
  expect(document.body).not.toHaveTextContent("private-detail");
  expect(screen.queryByRole("table")).not.toBeInTheDocument();
});

it("drops slow comparisons on timeout and releases the hold on review expiry or unmount", async () => {
  jest.useFakeTimers();
  let finish!: (value: string) => void;
  send.mockImplementation(
    () =>
      new Promise((resolve) => {
        finish = resolve;
      }),
  );
  const { props, rerender, unmount } = open();
  fireEvent.click(button("Compare"));
  act(() => {
    jest.advanceTimersByTime(30000);
  });
  expect(button("Keep original")).toBeDisabled();
  expect(button("Compare")).toBeDisabled();
  expect(screen.getByRole("status")).toHaveTextContent(/waiting for the wallet/i);
  await act(async () => finish(JSON.stringify(reply)));
  expect(button("Keep original")).toBeEnabled();
  expect(screen.getByRole("status")).toHaveTextContent(/unavailable/i);
  fireEvent.click(button("Compare"));
  rerender(<QuantumLensCompare {...props} review={{ ...original, reviewId: "local-2" }} />);
  await act(async () => finish(JSON.stringify(reply)));
  expect(screen.queryByRole("textbox")).not.toBeInTheDocument();
  expect(props.onBusy).toHaveBeenLastCalledWith(false);
  fireEvent.click(button("Compare a Unified Address"));
  enter(address);
  fireEvent.click(button("Compare"));
  unmount();
  await act(async () => finish(JSON.stringify(reply)));
  expect(props.onBusy.mock.calls).toEqual([[true], [false], [true], [false]]);
  expect(props.onEdit).not.toHaveBeenCalled();
});

it("keeps malformed addresses out of IPC and disables comparisons during authorization", () => {
  const { props, rerender } = open();
  for (const value of ["", "u1 two", "u1λ", "x".repeat(2049)]) {
    enter(value);
    fireEvent.keyDown(screen.getByRole("textbox"), { key: "Enter" });
    expect(button("Compare")).toBeDisabled();
  }
  fireEvent.click(button("Keep original"));
  rerender(<QuantumLensCompare {...props} disabled />);
  expect(button("Compare a Unified Address")).toBeDisabled();
  expect(send).not.toHaveBeenCalled();
});
