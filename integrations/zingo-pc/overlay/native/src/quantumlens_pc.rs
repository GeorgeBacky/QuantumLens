//! Private PC trial. A preview is an in-memory reference for comparison only.
//! Nothing in this module can sign, transmit or authorize a transaction.
use crate::{cause_chain, quantumlens, send_request};
use json::{object, JsonValue};
use std::sync::{Mutex, MutexGuard};
use tokio::time::{Duration, Instant};
use zcash_client_backend::zip321::TransactionRequest;
use zcash_protocol::consensus::BlockHeight;
use zingolib::{
    config::ChainType,
    data::proposal::{total_fee, ProportionalFeeProposal},
    lightclient::LightClient,
};
use zip32::AccountId;

#[path = "quantumlens_compare.rs"]
mod comparison;

#[cfg(test)]
#[path = "quantumlens_pc_tests.rs"]
mod tests;

const LIFETIME: Duration = Duration::from_secs(5 * 60);

// The open wallet owns exactly one review. All access except the expiry timer
// is under LIGHTCLIENT, including invalidation before replacing that wallet.
// The timer takes only this mutex. Never hold it across an await.
static REVIEW: Mutex<Option<Review>> = Mutex::new(None);

fn slot() -> MutexGuard<'static, Option<Review>> {
    REVIEW.lock().unwrap_or_else(|poisoned| {
        let mut guard = poisoned.into_inner();
        *guard = None;
        REVIEW.clear_poison();
        guard
    })
}

pub(super) fn forget() {
    *slot() = None;
}

fn discard(current: &mut Option<Review>, id: &str) -> bool {
    if current.as_ref().is_some_and(|review| review.id == id) {
        *current = None;
        true
    } else {
        false
    }
}

fn payment_request(payments: &JsonValue) -> Option<TransactionRequest> {
    if !payments.is_array()
        || payments.is_empty()
        || payments.members().any(|row| {
            !row.is_object()
                || row.len() != 2 + usize::from(row.has_key("memo"))
                || (row.has_key("memo") && row["memo"].as_str().is_none())
        })
    {
        return None;
    }
    send_request(payments).ok()
}

// No Debug or serialization of this value. Input references, addresses,
// amounts and memos remain local to the wallet process.
struct Review {
    id: String,
    expires: Instant,
    chain: ChainType,
    payments: JsonValue,
    fee: u64,
    privacy: JsonValue,
    plan: ProportionalFeeProposal,
}

impl Review {
    fn capture(
        chain: ChainType,
        payments: JsonValue,
        plan: ProportionalFeeProposal,
    ) -> Option<(Self, JsonValue)> {
        let fee = total_fee(&plan).ok()?.into_u64();
        let privacy = quantumlens::review(chain, &plan);
        let mut nonce = [0u8; 16];
        getrandom::fill(&mut nonce).ok()?;
        let id = hex::encode(nonce);
        let answer = object! {
            "fee" => fee,
            "privacy" => privacy.clone(),
            "reviewId" => id.clone(),
        };
        Some((
            Self {
                id,
                expires: Instant::now() + LIFETIME,
                chain,
                payments,
                fee,
                privacy,
                plan,
            },
            answer,
        ))
    }

    fn matches(&self, fresh: &ProportionalFeeProposal) -> bool {
        // Step equality includes the ordered requests and memos, actual input
        // references, payment pools, change, anchors and per-step balances.
        // ZIP 317 FeeRule lacks Eq. Compare its effective parameters at the
        // same target as well as the actual fee and the rendered assessment.
        let height = BlockHeight::from(self.plan.min_target_height());
        let before = self.plan.fee_rule();
        let after = fresh.fee_rule();
        self.plan.steps() == fresh.steps()
            && self.plan.min_target_height() == fresh.min_target_height()
            && self.plan.proposed_version() == fresh.proposed_version()
            && self.plan.confirmations_policy() == fresh.confirmations_policy()
            && before.grace_actions() == after.grace_actions()
            && before.p2pkh_standard_output_size() == after.p2pkh_standard_output_size()
            && before.legacy_input_bytes_per_action(&self.chain, height)
                == after.legacy_input_bytes_per_action(&self.chain, height)
            && before.marginal_fee(&self.chain, height) == after.marginal_fee(&self.chain, height)
            && total_fee(fresh).is_ok_and(|fee| fee.into_u64() == self.fee)
            && quantumlens::review(self.chain, fresh) == self.privacy
            && Instant::now() < self.expires
    }
}

// Consume before parsing: an invalid or repeated confirmation cannot reuse it.
fn consume(
    current: &mut Option<Review>,
    chain: ChainType,
    raw: &str,
) -> Option<(Review, TransactionRequest)> {
    let review = current.take()?;
    let args = json::parse(raw).ok()?;
    if args.len() != 5
        || args["kind"] != "quantumlens-reviewed"
        || args["reviewId"].as_str() != Some(review.id.as_str())
        || args["fee"].as_u64() != Some(review.fee)
        || args["privacy"] != review.privacy
        || args["payments"] != review.payments
        || chain != review.chain
        || Instant::now() >= review.expires
        || !matches!(
            review.privacy["status"].as_str(),
            Some("modeled" | "partial" | "unavailable")
        )
    {
        return None;
    }
    let request = payment_request(&review.payments)?;
    Some((review, request))
}

pub(super) fn preview_error() -> String {
    object! { "error" => "quantumlens-preview-failed" }.dump()
}

/// Object requests on the fee endpoint never create or clear a stored proposal.
pub(super) async fn preview(client: &LightClient, mut args: JsonValue) -> String {
    // A comparison refers to an existing review. It can neither acquire a
    // spend grant nor replace the original reviewed payment.
    if args["kind"] == "quantumlens-compare" {
        let (Some(id), Some(address)) = (args["reviewId"].as_str(), args["address"].as_str())
        else {
            return preview_error();
        };
        if args.len() != 3 || id.len() != 32 || !(1..=2048).contains(&address.len()) {
            return preview_error();
        }
        return comparison::compare(client, id, address)
            .await
            .map(|report| report.dump())
            .unwrap_or_else(preview_error);
    }
    let quote = match args["kind"].as_str() {
        Some("quantumlens-discard") if args.len() == 2 => {
            let Some(id) = args["reviewId"].as_str() else {
                return preview_error();
            };
            return object! { "discarded" => discard(&mut slot(), id) }.dump();
        }
        Some("quantumlens-quote") => true,
        Some("quantumlens-preview") => {
            forget();
            false
        }
        _ => return preview_error(),
    };
    if args.len() != 2 {
        return preview_error();
    }
    let payments = args["payments"].take();
    let Some(request) = payment_request(&payments) else {
        return preview_error();
    };
    if let Some(refusal) = crate::refuse_while_deposit_resumes(client).await {
        return if quote { refusal } else { preview_error() };
    }
    let plan = match client.preview_send(request, AccountId::ZERO).await {
        Ok(plan) => plan,
        Err(e) if quote => return object! { "error" => cause_chain(&e) }.dump(),
        Err(_) => return preview_error(),
    };
    if quote {
        return match total_fee(&plan) {
            Ok(fee) => object! { "fee" => fee.into_u64() },
            Err(e) => object! { "error" => cause_chain(&e) },
        }
        .dump();
    }
    let Some((review, answer)) = Review::capture(client.chain_type(), payments, plan) else {
        return preview_error();
    };
    // Drop even a review abandoned by a renderer crash. The task retains only
    // the opaque ID and deadline, never a copy of the proposal or wallet.
    let id = review.id.clone();
    let expires = review.expires;
    *slot() = Some(review);
    tokio::spawn(async move {
        tokio::time::sleep_until(expires).await;
        discard(&mut slot(), &id);
    });
    answer.dump()
}

/// Called only from the existing guarded confirm under its exclusive lock.
/// A pending OP_RETURN recovery is never replaced or cleared here.
pub(super) async fn prepare_reviewed(client: &mut LightClient, raw: &str) -> bool {
    let Some((review, request)) = consume(&mut slot(), client.chain_type(), raw) else {
        return false;
    };
    if crate::refuse_while_deposit_resumes(client).await.is_some() {
        return false;
    }
    let Ok(fresh) = client.propose_send(request, AccountId::ZERO).await else {
        return false;
    };
    if !review.matches(&fresh) {
        client.clear_proposal().await;
        return false;
    }
    true
}
