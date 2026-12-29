import { useLayoutEffect, useRef, useState } from "react";
import { ipcRenderer, native } from "../../electronBridge";
import type SendManyJsonType from "./components/SendManyJSONType";
import { parseReview, PrivacyReview, WalletReview } from "./quantumLens";

type Ticket = {
  review: WalletReview;
  payments: SendManyJsonType[];
  handedOff: boolean;
};

export function cancelReview(reviewId: string) {
  // Native expiry also clears abandoned reviews after a renderer exits.
  void Promise.resolve(ipcRenderer.invoke("spend:cancel-review", reviewId)).catch(() => undefined);
}

// Zingo holds one native review. Preserve request order even across remounts.
let previews = Promise.resolve();

// A closed comparison can still own the native preview slot. A reopened
// confirmation must wait for that call, including after a timeout or rejection.
export function previewAlternative(reviewId: string, address: string) {
  const pending = native.send(JSON.stringify({ kind: "quantumlens-compare", reviewId, address }));
  previews = Promise.allSettled([previews, pending]).then(() => undefined);
  return pending;
}

export function useQuantumLens(enabled: boolean, payments: SendManyJsonType[], identity: string, rows: number) {
  const [revision, setRevision] = useState(0);
  const [state, setState] = useState<{ key: string; ticket: Ticket | null } | null>(null);
  const [accepted, setAccepted] = useState<string | null>(null);
  const [authorizing, setAuthorizing] = useState(false);
  const live = useRef<Ticket | null>(null);
  const prompt = useRef(false);
  const batch = enabled ? JSON.stringify(payments) : "";
  const key = enabled ? JSON.stringify([identity, revision, batch]) : "";

  useLayoutEffect(() => {
    setState(null);
    setAccepted(null);
    if (!key) return;
    let active = true;
    let expiry: ReturnType<typeof setTimeout>;
    let ticket: Ticket | null = null;
    const invalidate = () => {
      if (ticket && !ticket.handedOff) cancelReview(ticket.review.reviewId);
      ticket = null;
      live.current = null;
    };
    previews = previews.then(async () => {
      if (!active) return;
      const snapshot: SendManyJsonType[] = JSON.parse(batch);
      let review: WalletReview | null = null;
      try {
        const response = await native.send(JSON.stringify({ kind: "quantumlens-preview", payments: snapshot }));
        review = parseReview(response, snapshot.length);
      } catch {
        // An IPC rejection may contain sensitive details.
      }
      if (!active) {
        if (review) cancelReview(review.reviewId);
        return;
      }
      if (review) {
        ticket = { review, payments: snapshot, handedOff: false };
        live.current = ticket;
        expiry = setTimeout(() => {
          invalidate();
          setState({ key, ticket: null });
          setAccepted(null);
        }, 290_000);
      }
      setState({ key, ticket });
    });
    return () => {
      active = false;
      clearTimeout(expiry);
      invalidate();
    };
  }, [key, batch]);

  const ticket = state?.key === key ? state.ticket : null;
  const review = ticket?.review;
  const restricted = review?.privacy.status === "restricted";
  const report: PrivacyReview | null =
    review && !restricted && payments.length !== rows
      ? { status: "unavailable", reason: "split-memo" }
      : (review?.privacy ?? null);
  const limited = report?.status === "partial" || report?.status === "unavailable";
  const acknowledged = !!review && review.reviewId === accepted;
  const ready = !!ticket && !ticket.handedOff && !restricted && (!limited || acknowledged) && !authorizing;

  async function authorize() {
    if (!ready || !ticket || ticket !== live.current || ticket.handedOff || prompt.current) return;
    prompt.current = true;
    setAuthorizing(true);
    try {
      const approved = await ipcRenderer.invoke("spend:authorize", ticket.review.reviewId);
      if (ticket !== live.current) return;
      if (approved !== true) return false;
      ticket.handedOff = true;
      return ticket;
    } catch {
      return false;
    } finally {
      prompt.current = false;
      setAuthorizing(false);
    }
  }

  return {
    review,
    report,
    limited,
    acknowledged,
    ready,
    authorize,
    authorizing,
    pending: !!key && state?.key !== key,
    retry: () => setRevision((n) => n + 1),
    acknowledge: (checked: boolean) => setAccepted((checked && review?.reviewId) || null),
  };
}
