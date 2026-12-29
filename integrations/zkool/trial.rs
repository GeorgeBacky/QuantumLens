//! Offline fixture only. See README.md for the exact upstream code being exercised.
#![allow(dead_code)]

mod quantumlens;

use plan::{PaymentRequest, PlanMode, PlanOutputs, target_height};
use pool::{NUM_POOLS, PoolMask};
use quantum_core::{
    proposal::{Exposure::*, Status},
    recommendation::{Advantage, Decision},
    review::{NoticeCode, NoticeScope, PaymentReview},
};
use quantumlens::{Unavailable::*, compare, review};
use zcash_protocol::consensus::Network::{MainNetwork, TestNetwork};

include!("target/trial/model.rs");

mod pool {
    include!("target/trial/pool.rs");
}

mod plan {
    use super::{InputNote, NUM_POOLS, Recipient, RecipientState};
    use zcash_protocol::consensus::{BlockHeight, Network, NetworkUpgrade, Parameters};
    // Opaque fields unrelated to selecting ZEC or reviewing pool visibility.
    pub struct IssuanceInfo;
    pub mod orchard {
        pub struct NoteVersion;
    }
    include!("target/trial/plan.rs");
}

mod fee {
    use zcash_protocol::consensus::{BlockHeight, NetworkUpgrade, Parameters};
    const P2PKH_STANDARD_OUTPUT_SIZE: usize = 34;
    include!("target/trial/fee.rs");
}

mod solve {
    // Keep Zkool's diagnostics out of the trial.
    macro_rules! info {
        ($($args:tt)*) => { let _ = format_args!($($args)*); };
    }
    include!("target/trial/solve.rs");
}

const NU8: u32 = 3_685_000;

// Start with fabricated ZEC candidates and already resolved pool indices. The
// selection, fee, spend markers and change come from the pinned planner code.
fn select(candidates: &[(u8, u64)], payments: &[(u8, u64)]) -> Result<PlanOutputs, &'static str> {
    let mut input_pools = vec![vec![]; NUM_POOLS];
    let mut notes = Vec::new();
    for (id, &(pool, amount)) in candidates.iter().enumerate() {
        let group = &mut input_pools[usize::from(pool)];
        notes.push(solve::Note {
            pool,
            amount,
            pool_index: group.len(),
            uncompressed: false,
            post_quantum: false,
            asset_index: 0,
        });
        group.push(InputNote {
            id: id as u32 + 700_001,
            height: NU8 - 30,
            amount,
            remaining: amount,
            pool,
            id_asset: None,
            asset_base: vec![0; 32],
            taddress: (pool == 0).then_some(17),
            uncompressed: false,
            post_quantum: false,
            locked: false,
        });
    }
    let mut outputs = Vec::new();
    let mut recipient_states = Vec::new();
    for &(pool, amount) in payments {
        outputs.push(solve::Output {
            pool,
            amount,
            asset_index: 0,
            t_size: if pool == 0 { fee::P2PKH_OUTPUT_SIZE } else { 0 },
        });
        recipient_states.push(RecipientState {
            recipient: Recipient {
                address: "synthetic-address".into(),
                amount,
                asset_base: vec![0; 32],
                user_memo: (pool != 0).then(|| "synthetic-memo".into()),
                ..Recipient::default()
            },
            remaining: 0,
            pool_mask: PoolMask::from_pool(pool),
            asset_base: vec![0; 32],
        });
    }
    let cost_per_action = fee::REDUCED_COST_PER_ACTION;
    let use_v7 = false;
    let selection = solve::select_notes(
        &notes,
        &outputs,
        cost_per_action,
        fee::InputPricing::at(&MainNetwork, NU8, use_v7),
        false,
        false,
        payments[0].1,
        solve::ALL_CHANGE_POOLS,
        plan::is_sapling_closed(&MainNetwork, NU8),
    )
    .ok_or("no selection")?;
    let fee = selection.fee;
    let ironwood_active = true;
    let has_zsa = false;
    let orchard_note_version = plan::orchard::NoteVersion;
    let price = None;
    let pays_post_quantum = false;
    include!("target/trial/finish.rs")
}

fn inspect(plan: &PlanOutputs) -> Result<PaymentReview, quantumlens::Unavailable> {
    review(
        &MainNetwork,
        target_height(NU8 - 1),
        &PlanMode::Standard,
        plan.recipient_states.len(),
        plan,
    )
}

fn synthetic_request() -> PaymentRequest {
    PaymentRequest {
        recipients: vec![Recipient {
            address: "synthetic-address".into(),
            amount: 25_000_000,
            user_memo: Some("synthetic-memo".into()),
            ..Recipient::default()
        }],
        src_pools: 0b1001,
        ..PaymentRequest::default()
    }
}

#[test]
fn two_funding_selections_recommend_the_ironwood_note_in_either_order() {
    let request = synthetic_request();
    let public = select(&[(0, 50_000_000)], &[(3, 25_000_000)]).unwrap();
    let shielded = select(&[(3, 50_000_000)], &[(3, 25_000_000)]).unwrap();
    for (plans, index) in [([&public, &shielded], 1), ([&shielded, &public], 0)] {
        let result = compare(&MainNetwork, NU8, &PlanMode::Standard, &request, plans).unwrap();
        assert_eq!(result.decision, Decision::Recommended);
        assert_eq!(result.recommended_index, Some(index));
        assert_eq!(result.assessments[index].sender, Hidden);
        let pair = &result.comparisons[0];
        let advantages = if index == 1 {
            &pair.right_advantages
        } else {
            &pair.left_advantages
        };
        assert_eq!(
            advantages.as_slice(),
            &[
                Advantage::Sender,
                Advantage::RecipientAmount { index: 0 },
                Advantage::PublicChange,
            ]
        );
        let json = serde_json::to_string(&result).unwrap();
        for value in ["synthetic-", "25000000", "50000000", "700001"] {
            assert!(!json.contains(value));
        }
        if index == 1 {
            println!("{json}");
        }
    }
}

#[test]
fn comparison_checks_the_original_intent_on_both_sides() {
    let public = select(&[(0, 50_000_000)], &[(3, 25_000_000)]).unwrap();
    let shielded = select(&[(3, 50_000_000)], &[(3, 25_000_000)]).unwrap();
    let request = synthetic_request();
    let rejected = |intent: &PaymentRequest, other: &PlanOutputs| {
        compare(
            &MainNetwork,
            NU8,
            &PlanMode::Standard,
            intent,
            [&public, other],
        )
        .unwrap_err()
    };
    for edit in 0..7 {
        let mut edited = request.clone();
        match edit {
            0 => edited.recipients[0].address.push('!'),
            1 => edited.recipients[0].amount += 1,
            2 => edited.recipients[0].user_memo = None,
            3 => edited.recipients[0].memo_bytes = Some(vec![1]),
            4 => edited.recipients[0].pools = Some(1),
            5 => edited.src_pools = 8,
            _ => edited.use_v7 = true,
        }
        assert_eq!(rejected(&edited, &shielded), MismatchedIntent);
    }
    let changed = select(&[(3, 50_000_000)], &[(3, 25_000_001)]).unwrap();
    assert_eq!(rejected(&request, &changed), MismatchedIntent);
    let changed = select(&[(3, 50_000_000)], &[(2, 25_000_000)]).unwrap();
    assert_eq!(rejected(&request, &changed), MismatchedIntent);
    let mut deducting = request;
    deducting.recipient_pays_fee = true;
    assert_eq!(rejected(&deducting, &shielded), UnsupportedPlan);

    // The same total and set of payments are insufficient if the order changes.
    let rows = [(3, 8_000_000), (3, 17_000_000)];
    let first = select(&[(0, 50_000_000)], &rows).unwrap();
    let mut second = select(&[(3, 50_000_000)], &rows).unwrap();
    let intent = PaymentRequest {
        recipients: first
            .recipient_states
            .iter()
            .map(|r| r.recipient.clone())
            .collect(),
        ..synthetic_request()
    };
    let check = |other: &PlanOutputs| {
        compare(
            &MainNetwork,
            NU8,
            &PlanMode::Standard,
            &intent,
            [&first, other],
        )
    };
    assert!(check(&second).is_ok());
    second.recipient_states.swap(0, 1);
    assert_eq!(check(&second).unwrap_err(), MismatchedIntent);
}

#[test]
fn selected_ironwood_excludes_unused_public_coin() {
    let plan = select(&[(0, 100_000_000), (3, 50_000_000)], &[(3, 25_000_000)]).unwrap();
    assert!(!plan.input_pools[0][0].is_used());
    assert!(plan.input_pools[3][0].is_used());
    assert_eq!(
        (plan.fee, plan.change_pool, plan.change),
        (2_000, 3, 24_998_000)
    );
    let result = inspect(&plan).unwrap();
    let report = &result.assessment;
    assert!(matches!(report.status, Status::Modeled));
    assert_eq!(report.sender, Hidden);
    assert_eq!(report.recipients[0].amount, Hidden);
    assert_eq!(report.change, [Hidden]);
    assert_eq!(report.fee, Public);
    let json = serde_json::to_string(&result).unwrap();
    for private in [
        "synthetic-",
        "700002",
        "50000000",
        "25000000",
        "24998000",
        "2000",
    ] {
        assert!(!json.contains(private));
    }
    println!("{json}");
}

#[test]
fn transparent_recipient_and_shielded_change() {
    let plan = select(&[(3, 50_000_000)], &[(0, 25_000_000)]).unwrap();
    let result = inspect(&plan).unwrap();
    let row = &result.assessment.recipients[0];
    assert_eq!((row.address, row.amount), (Public, Public));
    assert_eq!(result.assessment.change, [Hidden]);
    assert_eq!(result.notices[0].code, NoticeCode::PublicRecipient);
}

#[test]
fn exact_spend_has_no_change_output() {
    let plan = select(&[(3, 25_002_000)], &[(3, 25_000_000)]).unwrap();
    assert_eq!(plan.change, 0);
    assert!(inspect(&plan).unwrap().assessment.change.is_empty());
}

#[test]
fn shielding_discloses_the_sender_and_change() {
    let plan = select(&[(0, 50_000_000)], &[(3, 25_000_000)]).unwrap();
    let result = inspect(&plan).unwrap();
    assert_eq!(result.assessment.sender, Public);
    assert_eq!(result.assessment.recipients[0].address, Hidden);
    assert_eq!(result.assessment.recipients[0].amount, Inferable);
    assert_eq!(result.assessment.change, [Public]);
    assert!(
        result
            .notices
            .iter()
            .any(|n| n.code == NoticeCode::PublicChange)
    );
}

#[test]
fn sapling_can_fund_ironwood_but_the_solver_refuses_the_reverse() {
    let plan = select(&[(1, 50_000_000)], &[(3, 25_000_000)]).unwrap();
    let result = inspect(&plan).unwrap();
    assert_eq!(result.assessment.recipients[0].amount, Inferable);
    assert_eq!(result.notices[0].code, NoticeCode::PoolTransfer);
    assert!(select(&[(3, 50_000_000)], &[(1, 25_000_000)]).is_err());
}

#[test]
fn orchard_payment_keeps_the_sdk_restriction() {
    // At this boundary a selected pool is not proof of a valid recipient.
    let plan = select(&[(2, 50_000_000)], &[(2, 25_000_000)]).unwrap();
    let result = inspect(&plan).unwrap();
    assert!(matches!(result.assessment.status, Status::Restricted));
    assert_eq!(result.assessment.recipients[0].amount, Unknown);
    assert_eq!(result.notices.len(), 1);
    assert_eq!(result.notices[0].code, NoticeCode::RestrictedPlan);
}

#[test]
fn mixed_recipients_keep_their_indices_and_uncertainty() {
    let plan = select(&[(3, 50_000_000)], &[(3, 1_000_000), (0, 2_000_000)]).unwrap();
    let result = inspect(&plan).unwrap();
    assert!(matches!(result.assessment.status, Status::Partial));
    assert_eq!(result.assessment.recipients[0].amount, Unknown);
    assert_eq!(result.assessment.recipients[1].amount, Public);
    assert!(
        result
            .notices
            .iter()
            .any(|n| n.code == NoticeCode::PublicRecipient
                && n.scope == NoticeScope::Recipient { index: 1 })
    );
}

#[test]
fn activation_uses_the_planners_target_and_requires_mainnet() {
    let plan = select(&[(3, 50_000_000)], &[(3, 1_000_000)]).unwrap();
    let at = |network, height| review(&network, height, &PlanMode::Standard, 1, &plan);
    assert!(at(MainNetwork, target_height(NU8 - 1)).is_ok());
    assert_eq!(
        at(MainNetwork, target_height(NU8 - 2)).unwrap_err(),
        UnsupportedUpgrade
    );
    assert_eq!(at(MainNetwork, u32::MAX).unwrap_err(), UnsupportedUpgrade);
    assert_eq!(at(TestNetwork, 4_800_000).unwrap_err(), UnsupportedNetwork);
}

#[test]
fn unsupported_modes_and_unmatched_recipients_are_unavailable() {
    let plan = select(&[(3, 50_000_000)], &[(3, 1_000_000)]).unwrap();
    for mode in [
        PlanMode::ShieldOneAddress,
        PlanMode::Migration {
            notes: vec![1],
            anchor: None,
        },
        PlanMode::Issuance(&plan::IssuanceInfo),
    ] {
        assert_eq!(
            review(&MainNetwork, NU8, &mode, 1, &plan).unwrap_err(),
            UnsupportedPlan
        );
    }
    assert_eq!(
        review(&MainNetwork, NU8, &PlanMode::Standard, 2, &plan).unwrap_err(),
        IncompleteSelection
    );
}

#[test]
fn ambiguous_invalid_and_unfunded_entries_do_not_produce_a_review() {
    let mut plan = select(&[(3, 50_000_000)], &[(3, 1_000_000)]).unwrap();
    for mask in [0, 12, 16, 128] {
        plan.recipient_states[0].pool_mask = PoolMask(mask);
        assert_eq!(inspect(&plan).unwrap_err(), IncompleteSelection);
    }
    plan.recipient_states[0].pool_mask = PoolMask(8);
    plan.input_pools[3][0].remaining = 1;
    assert_eq!(inspect(&plan).unwrap_err(), IncompleteSelection);
    plan.input_pools[3][0].remaining = 0;
    plan.change += 1;
    assert_eq!(inspect(&plan).unwrap_err(), IncompleteSelection);
    plan.change -= 1;
    plan.change_pool = 4;
    assert_eq!(inspect(&plan).unwrap_err(), IncompleteSelection);
    plan.change_pool = 3;
    plan.input_pools[3].clear();
    assert_eq!(inspect(&plan).unwrap_err(), IncompleteSelection);
}

#[test]
fn other_assets_and_aggregate_pq_flags_are_unsupported() {
    let mut plan = select(&[(3, 50_000_000)], &[(0, 1_000_000)]).unwrap();
    plan.pays_post_quantum = true;
    assert_eq!(inspect(&plan).unwrap_err(), UnsupportedPlan);
    plan.pays_post_quantum = false;
    plan.recipient_states[0].asset_base[0] = 1;
    assert_eq!(inspect(&plan).unwrap_err(), UnsupportedPlan);
    plan.recipient_states[0].asset_base[0] = 0;
    plan.input_pools[3][0].asset_base[0] = 1;
    assert_eq!(inspect(&plan).unwrap_err(), UnsupportedPlan);
}

#[test]
fn oversized_groups_are_rejected() {
    let mut plan = select(&[(3, 50_000_000)], &[(3, 1_000_000)]).unwrap();
    plan.input_pools[3] = vec![plan.input_pools[3][0].clone(); 65];
    assert_eq!(inspect(&plan).unwrap_err(), SizeLimit);
    plan.input_pools[3].truncate(1);
    plan.recipient_states = vec![plan.recipient_states[0].clone(); 65];
    assert_eq!(inspect(&plan).unwrap_err(), SizeLimit);
}
