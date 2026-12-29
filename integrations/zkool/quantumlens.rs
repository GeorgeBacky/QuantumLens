//! For rust/src/pay/quantumlens.rs, after standard plan_outputs calls.
//! Borrow Zkool's plan locally. Only pool categories cross the SDK boundary.
use super::plan::{PaymentRequest, PlanMode, PlanOutputs};
use quantum_core::{
    proposal::{Pool, Proposal},
    recommendation::{PrivacyRecommendation, recommend_payment},
    review::{PaymentReview, review_payment},
};
use zcash_protocol::consensus::{BlockHeight, BranchId, NetworkType, Parameters};

#[derive(Debug, PartialEq, Eq)]
pub(super) enum Unavailable {
    UnsupportedNetwork,
    UnsupportedUpgrade,
    UnsupportedPlan,
    MismatchedIntent,
    IncompleteSelection,
    SizeLimit,
}

use Unavailable::*;

fn pool(index: u8) -> Result<Pool, Unavailable> {
    match index {
        0 => Ok(Pool::Transparent),
        1 => Ok(Pool::Sapling),
        2 => Ok(Pool::Orchard),
        3 => Ok(Pool::Ironwood),
        _ => Err(IncompleteSelection),
    }
}

fn summarize(plan: &PlanOutputs, expected_recipients: usize) -> Result<Proposal, Unavailable> {
    if !plan.ironwood_active {
        return Err(UnsupportedUpgrade);
    }
    if plan.input_pools.len() != 4
        || expected_recipients == 0
        || plan.recipient_states.len() != expected_recipients
    {
        return Err(IncompleteSelection);
    }
    if expected_recipients > 64 {
        return Err(SizeLimit);
    }
    // This flag is aggregate. It cannot identify individual PQ destinations.
    if plan.pays_post_quantum {
        return Err(UnsupportedPlan);
    }
    let mut inputs = Vec::new();
    let mut available = 0u64;
    for (index, notes) in plan.input_pools.iter().enumerate() {
        for note in notes.iter().filter(|n| n.is_used()) {
            if inputs.len() == 64 {
                return Err(SizeLimit);
            }
            if note.asset_base != [0; 32] || note.id_asset.is_some() {
                return Err(UnsupportedPlan);
            }
            if usize::from(note.pool) != index || note.remaining != 0 || note.locked {
                return Err(IncompleteSelection);
            }
            inputs.push(if note.post_quantum {
                if index != 0 || !plan.use_v7 {
                    return Err(IncompleteSelection);
                }
                Pool::PqTransparent
            } else {
                pool(note.pool)?
            });
            available = available
                .checked_add(note.amount)
                .ok_or(IncompleteSelection)?;
        }
    }
    let mut recipients = Vec::with_capacity(expected_recipients);
    for state in &plan.recipient_states {
        if state.asset_base != [0; 32] || state.recipient.asset_base != [0; 32] {
            return Err(UnsupportedPlan);
        }
        // The builder can omit a zero-valued transparent output. A mask with
        // several bits describes alternatives, not a resolved receiver.
        if state.remaining != 0 || state.recipient.amount == 0 || !state.pool_mask.single_pool() {
            return Err(IncompleteSelection);
        }
        let destination = state.pool_mask.to_best_pool().ok_or(IncompleteSelection)?;
        recipients.push(pool(destination)?);
        available = available
            .checked_sub(state.recipient.amount)
            .ok_or(IncompleteSelection)?;
    }
    if inputs.is_empty() || plan.fee == 0 || available.checked_sub(plan.fee) != Some(plan.change) {
        return Err(IncompleteSelection);
    }
    let mut change = Vec::new();
    if plan.change > 0 {
        // Transparent change can depend on the address selected later by SpendMaterial.
        if plan.change_pool == 0 && inputs.contains(&Pool::PqTransparent) {
            return Err(UnsupportedPlan);
        }
        change.push(pool(plan.change_pool)?);
    }
    Ok(Proposal {
        inputs,
        recipients,
        change,
    })
}

fn check_context(
    network: &impl Parameters,
    target_height: u32,
    mode: &PlanMode<'_>,
) -> Result<(), Unavailable> {
    if network.network_type() != NetworkType::Main {
        return Err(UnsupportedNetwork);
    }
    if target_height == u32::MAX
        || BranchId::for_height(network, BlockHeight::from_u32(target_height)) != BranchId::Nu8
    {
        return Err(UnsupportedUpgrade);
    }
    if !matches!(mode, PlanMode::Standard) {
        return Err(UnsupportedPlan);
    }
    Ok(())
}

pub(super) fn review(
    network: &impl Parameters,
    target_height: u32,
    mode: &PlanMode<'_>,
    expected_recipients: usize,
    plan: &PlanOutputs,
) -> Result<PaymentReview, Unavailable> {
    check_context(network, target_height, mode)?;
    let proposal = summarize(plan, expected_recipients)?;
    review_payment(&proposal).ok_or(IncompleteSelection)
}

/// Two funding choices made together for one sender-paid request. The caller
/// owns the common network, target height, account and planning session.
pub(super) fn compare(
    network: &impl Parameters,
    target_height: u32,
    mode: &PlanMode<'_>,
    request: &PaymentRequest,
    plans: [&PlanOutputs; 2],
) -> Result<PrivacyRecommendation, Unavailable> {
    check_context(network, target_height, mode)?;
    if request.recipient_pays_fee || plans[0].cost_per_action != plans[1].cost_per_action {
        return Err(UnsupportedPlan);
    }
    let checked = |plan: &PlanOutputs| {
        let summary = summarize(plan, request.recipients.len())?;
        if request.use_v7 && !plan.use_v7 {
            return Err(MismatchedIntent);
        }
        for (index, group) in plan.input_pools.iter().enumerate() {
            if request.src_pools & (1 << index) == 0 && group.iter().any(|n| n.is_used()) {
                return Err(MismatchedIntent);
            }
        }
        for (expected, state) in request.recipients.iter().zip(&plan.recipient_states) {
            let actual = &state.recipient;
            if expected.address.is_empty()
                || expected.address != actual.address
                || expected.amount != actual.amount
                || expected.user_memo != actual.user_memo
                || expected.memo_bytes != actual.memo_bytes
                || (!expected.asset_base.is_empty() && expected.asset_base != [0; 32])
                || expected
                    .pools
                    .is_some_and(|mask| mask & state.pool_mask.0 == 0)
            {
                return Err(MismatchedIntent);
            }
        }
        Ok(summary)
    };
    let a = checked(plans[0])?;
    let b = checked(plans[1])?;
    if a.recipients != b.recipients {
        return Err(MismatchedIntent);
    }
    recommend_payment(&[a, b]).ok_or(IncompleteSelection)
}
