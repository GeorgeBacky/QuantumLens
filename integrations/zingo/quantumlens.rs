//! Local assessment of the exact proposal already selected by Zingo's send command.
//! Keep the native plan in the wallet. Only the three ordered pool lists enter the SDK.
use json::{JsonValue, object};
use quantum_core::proposal::{Exposure, Pool, Proposal, Status, assess_proposal};
use zcash_client_backend::wallet::WalletTransparentCoin;
use zcash_protocol::{
    PoolType, ShieldedPool,
    consensus::{BlockHeight, NetworkUpgrade, Parameters},
};
use zingolib::{config::ChainType, data::proposal::ProportionalFeeProposal};

#[cfg(test)]
mod proposal_tests;

fn pool(kind: PoolType) -> Pool {
    match kind {
        PoolType::Transparent => Pool::Transparent,
        PoolType::Shielded(ShieldedPool::Ironwood) => Pool::Ironwood,
        PoolType::Shielded(ShieldedPool::Orchard) => Pool::Orchard,
        PoolType::Shielded(ShieldedPool::Sapling) => Pool::Sapling,
    }
}

fn exposure(field: Exposure) -> &'static str {
    match field {
        Exposure::Hidden => "hidden",
        Exposure::Public => "public",
        Exposure::Inferable => "inferable",
        Exposure::Unknown => "unknown",
    }
}

pub(super) fn summarize(plan: &ProportionalFeeProposal) -> Result<Proposal, &'static str> {
    if plan.steps().len() != 1 {
        return Err("unsupported-plan");
    }
    let step = plan.steps().first();
    let change = step.balance().proposed_change();
    let payments = step.transaction_request().payments();
    let destinations = step.payment_pools();
    let notes = step.shielded_inputs().map(|inputs| inputs.notes());
    let input_count = step
        .transparent_inputs()
        .len()
        .saturating_add(notes.map_or(0, |n| n.len()));
    if !(1..=64).contains(&input_count) || payments.len() > 64 || change.len() > 64 {
        return Err("size-limit");
    }
    if step.is_shielding()
        || !step.prior_step_inputs().is_empty()
        || payments.is_empty()
        || change.iter().any(|entry| entry.is_ephemeral())
        || !payments.keys().eq(destinations.keys())
    {
        return Err("unsupported-plan");
    }

    let inputs = step
        .transparent_inputs()
        .iter()
        .map(|input| match input.coin() {
            WalletTransparentCoin::Legacy(_) => Pool::Transparent,
            WalletTransparentCoin::Pq(_) => Pool::PqTransparent,
        })
        .chain(
            notes
                .into_iter()
                .flatten()
                .map(|received| pool(PoolType::Shielded(received.note().pool()))),
        )
        .collect();
    // Both maps are ordered by ZIP 321 index. Never infer the pool from an address
    // or use a payment index as a zero-based array offset.
    Ok(Proposal {
        inputs,
        recipients: destinations.values().copied().map(pool).collect(),
        change: change
            .iter()
            .map(|entry| pool(entry.output_pool()))
            .collect(),
    })
}

fn skip(reason: &'static str) -> JsonValue {
    object! { "status" => "unavailable", "reason" => reason }
}

pub(super) fn review(chain: ChainType, plan: &ProportionalFeeProposal) -> JsonValue {
    let scope = match chain {
        ChainType::Mainnet => "mainnet",
        ChainType::Regtest(_) => "regtest-simulation",
        ChainType::Testnet => return skip("unsupported-network"),
    };
    if !chain.is_nu_active(
        NetworkUpgrade::Nu8,
        BlockHeight::from(plan.min_target_height()),
    ) {
        return skip("inactive-upgrade");
    }
    let summary = match summarize(plan) {
        Ok(summary) => summary,
        Err(reason) => return skip(reason),
    };
    let Some(report) = assess_proposal(&summary) else {
        return skip("invalid-summary");
    };
    let status = match report.status {
        Status::Modeled => "modeled",
        Status::Partial => "partial",
        Status::Restricted => "restricted",
    };
    let recipients: Vec<_> = report
        .recipients
        .iter()
        .map(|payment| {
            object! {
                "address" => exposure(payment.address),
                "amount" => exposure(payment.amount),
            }
        })
        .collect();
    let change: Vec<_> = report.change.into_iter().map(exposure).collect();
    object! {
        "model" => "mainnet-nu8",
        "scope" => scope,
        "status" => status,
        "sender" => exposure(report.sender),
        "recipients" => recipients,
        "change" => change,
        "fee" => exposure(report.fee),
    }
}
