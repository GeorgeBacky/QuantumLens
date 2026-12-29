//! Match a wallet's local payment indices to the rows on its confirmation screen.
//! Derive a fresh plan from the selected transaction after each edit. Keep addresses,
//! amounts, memos, keys and persistent identifiers out of this summary.
use crate::proposal::{Assessment, Pool, Proposal, assess_proposal};
use crate::recommendation::{MAX_CANDIDATES, PrivacyRecommendation, recommend_payment};
use serde::Deserialize;
use std::collections::BTreeMap;

const MAX_ROWS: usize = 64;
// Indices must round-trip exactly through a JavaScript wallet.
const MAX_INDEX: u64 = (1 << 53) - 1;

#[derive(Debug, Clone, Copy, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum WalletNetwork {
    Mainnet,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct WalletPlan {
    pub network: WalletNetwork,
    pub steps: Vec<WalletStep>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(
    tag = "kind",
    rename_all = "camelCase",
    rename_all_fields = "camelCase",
    deny_unknown_fields
)]
pub enum WalletStep {
    Payment {
        inputs: Vec<Pool>,
        /// A permutation of the payment indices, in the order shown to the user.
        display_order: Vec<u64>,
        payments: Vec<IndexedPayment>,
        /// Empty only when the wallet confirms there is no change.
        change: Vec<WalletChange>,
    },
    Linked {},
    Internal {},
}

#[derive(Debug, Clone, Copy, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct IndexedPayment {
    pub index: u64,
    pub pool: Pool,
}

#[derive(Debug, Clone, Copy, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct WalletChange {
    pub pool: Pool,
    pub ephemeral: bool,
}

/// Discard any prior review on error. Only `Invalid` indicates a malformed plan.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum WalletPlanError {
    Invalid,
    MultiStep,
    Linked,
    Internal,
    Ephemeral,
}

impl std::fmt::Display for WalletPlanError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str(match self {
            Self::Invalid => "Invalid wallet plan",
            Self::MultiStep => "Multiple steps are unsupported",
            Self::Linked => "Linked payments are unsupported",
            Self::Internal => "Internal transfers are unsupported",
            Self::Ephemeral => "Ephemeral change is unsupported",
        })
    }
}

impl std::error::Error for WalletPlanError {}

/// Review one independent mainnet payment. Only ordered pool lists reach the engine.
/// A report cannot authorize a payment or establish spendability.
///
/// ```
/// use quantum_core::proposal::{Exposure, Pool::*};
/// use quantum_core::wallet::*;
///
/// let plan = WalletPlan {
///     network: WalletNetwork::Mainnet,
///     steps: vec![WalletStep::Payment {
///         inputs: vec![Ironwood],
///         display_order: vec![9, 2],
///         payments: vec![
///             IndexedPayment { index: 2, pool: Transparent },
///             IndexedPayment { index: 9, pool: Ironwood },
///         ],
///         change: vec![],
///     }],
/// };
/// let report = assess_wallet_plan(&plan)?;
/// assert_eq!(report.recipients[1].address, Exposure::Public);
/// # Ok::<(), WalletPlanError>(())
/// ```
pub fn assess_wallet_plan(plan: &WalletPlan) -> Result<Assessment, WalletPlanError> {
    let (proposal, _) = wallet_input(plan)?;
    assess_proposal(&proposal).ok_or(WalletPlanError::Invalid)
}

/// Compare alternative plans for one mainnet payment, keeping all payment
/// indices inside the wallet adapter. Every plan needs the same display order.
/// The wallet must confirm the same intent, amounts and recipients separately.
pub fn recommend_wallet_payment(
    plans: &[WalletPlan],
) -> Result<PrivacyRecommendation, WalletPlanError> {
    if !(2..=MAX_CANDIDATES).contains(&plans.len()) {
        return Err(WalletPlanError::Invalid);
    }
    let mut proposals = Vec::with_capacity(plans.len());
    let mut order = None;
    for plan in plans {
        let (proposal, rows) = wallet_input(plan)?;
        if order.is_some_and(|expected| rows != expected) {
            return Err(WalletPlanError::Invalid);
        }
        order = Some(rows);
        proposals.push(proposal);
    }
    recommend_payment(&proposals).ok_or(WalletPlanError::Invalid)
}

fn wallet_input(plan: &WalletPlan) -> Result<(Proposal, &[u64]), WalletPlanError> {
    use WalletPlanError::*;
    let WalletPlan {
        network: WalletNetwork::Mainnet,
        steps,
    } = plan;
    let (inputs, display_order, payments, change) = match steps.as_slice() {
        [] => return Err(Invalid),
        [WalletStep::Linked {}] => return Err(Linked),
        [WalletStep::Internal {}] => return Err(Internal),
        [
            WalletStep::Payment {
                inputs,
                display_order,
                payments,
                change,
            },
        ] => (inputs, display_order, payments, change),
        _ => return Err(MultiStep),
    };
    if !(1..=MAX_ROWS).contains(&inputs.len())
        || !(1..=MAX_ROWS).contains(&payments.len())
        || display_order.len() != payments.len()
        || change.len() > MAX_ROWS
    {
        return Err(Invalid);
    }

    let mut by_index = BTreeMap::new();
    for payment in payments {
        if payment.index > MAX_INDEX || by_index.insert(payment.index, payment.pool).is_some() {
            return Err(Invalid);
        }
    }
    // Removing each match rejects both missing indices and repeated display rows.
    let recipients = display_order
        .iter()
        .map(|index| by_index.remove(index).ok_or(Invalid))
        .collect::<Result<Vec<_>, _>>()?;
    if change.iter().any(|entry| entry.ephemeral) {
        return Err(Ephemeral);
    }
    Ok((
        Proposal {
            inputs: inputs.clone(),
            recipients,
            change: change.iter().map(|entry| entry.pool).collect(),
        },
        display_order,
    ))
}

#[cfg(test)]
mod tests {
    use super::{WalletPlanError::*, *};
    use crate::proposal::{
        Exposure::{Hidden, Public, Unknown},
        Status,
    };
    use serde_json::{Value, from_value, json};

    fn payment() -> Value {
        json!({
            "kind": "payment",
            "inputs": ["ironwood"],
            "displayOrder": [9, 2],
            "payments": [{"index": 2, "pool": "transparent"}, {"index": 9, "pool": "ironwood"}],
            "change": [{"pool": "ironwood", "ephemeral": false}]
        })
    }

    fn review(steps: Value) -> Result<Assessment, WalletPlanError> {
        let plan = from_value(json!({"network": "mainnet", "steps": steps})).unwrap();
        assess_wallet_plan(&plan)
    }

    #[test]
    fn matches_the_typescript_wallet_preview_in_display_order() {
        let report = review(json!([payment()])).unwrap();
        assert!(matches!(report.status, Status::Partial));
        assert_eq!(report.recipients[0].address, Hidden);
        assert_eq!(report.recipients[0].amount, Unknown);
        assert_eq!(report.recipients[1].address, Public);
        assert_eq!(report.recipients[1].amount, Public);
        assert_eq!(report.change, [Hidden]);
    }

    #[test]
    fn compares_local_rows_only_when_display_indices_match() {
        let plan = |step: Value| -> WalletPlan {
            from_value(json!({"network": "mainnet", "steps": [step]})).unwrap()
        };
        let mut public = payment();
        public["payments"][1]["pool"] = json!("transparent");
        let mut private = payment();
        private["payments"][0]["pool"] = json!("ironwood");
        private["payments"].as_array_mut().unwrap().reverse();
        let check = |other: Value| recommend_wallet_payment(&[plan(public.clone()), plan(other)]);
        let review = check(private.clone()).unwrap();
        assert_eq!(review.recommended_index, Some(1));
        assert_eq!(review.comparisons[0].right_advantages.len(), 4);
        let mut unmatched = private.clone();
        unmatched["displayOrder"] = json!([2, 9]);
        assert_eq!(check(unmatched).unwrap_err(), Invalid);
        let mut renamed = private.clone();
        renamed["displayOrder"][0] = json!(3);
        renamed["payments"][0]["index"] = json!(3);
        assert_eq!(check(renamed).unwrap_err(), Invalid);
        private["change"][0]["ephemeral"] = json!(true);
        assert_eq!(check(private).unwrap_err(), Ephemeral);
        assert_eq!(check(json!({"kind":"linked"})).unwrap_err(), Linked);
        assert_eq!(recommend_wallet_payment(&[]).unwrap_err(), Invalid);
        assert_eq!(
            recommend_wallet_payment(&vec![plan(payment()); 9]).unwrap_err(),
            Invalid
        );
    }

    #[test]
    fn preserves_restrictions_and_distinguishes_unknown_from_absent_change() {
        let mut step = payment();
        step["displayOrder"] = json!([0]);
        step["payments"] = json!([{"index": 0, "pool": "sapling"}]);
        step["change"] = json!([]);
        let report = review(json!([step])).unwrap();
        assert!(matches!(report.status, Status::Restricted));
        assert!(report.change.is_empty());

        step["payments"][0]["pool"] = json!("ironwood");
        assert!(matches!(
            review(json!([step])).unwrap().status,
            Status::Modeled
        ));
        step["change"] = json!([{"pool": "unknown", "ephemeral": false}]);
        let report = review(json!([step])).unwrap();
        assert!(matches!(report.status, Status::Partial));
        assert_eq!(report.change, [Unknown]);
    }

    #[test]
    fn never_selects_one_step_or_drops_ephemeral_change() {
        assert_eq!(review(json!([])).unwrap_err(), Invalid);
        assert_eq!(
            review(json!([payment(), payment()])).unwrap_err(),
            MultiStep
        );
        assert_eq!(review(json!([{"kind": "linked"}])).unwrap_err(), Linked);
        assert_eq!(review(json!([{"kind": "internal"}])).unwrap_err(), Internal);
        let mut step = payment();
        step["change"][0]["ephemeral"] = json!(true);
        assert_eq!(review(json!([step])).unwrap_err(), Ephemeral);
    }

    #[test]
    fn requires_a_one_to_one_mapping_before_review() {
        for order in [json!([2, 2]), json!([9, 7]), json!([9]), json!([])] {
            let mut step = payment();
            step["displayOrder"] = order;
            assert_eq!(review(json!([step])).unwrap_err(), Invalid);
        }
        for id in [2, MAX_INDEX + 1] {
            let mut step = payment();
            step["payments"][1]["index"] = json!(id);
            step["displayOrder"][0] = json!(id);
            assert_eq!(review(json!([step])).unwrap_err(), Invalid);
        }
    }

    #[test]
    fn enforces_list_limits_before_copying_pools() {
        let ids: Vec<_> = (0..64).map(|i| MAX_INDEX - i).collect();
        let mut step = payment();
        step["inputs"] = json!(vec!["ironwood"; 64]);
        step["displayOrder"] = json!(ids);
        step["payments"] = ids
            .iter()
            .map(|i| json!({"pool": "ironwood", "index": i}))
            .collect();
        step["change"] = json!(vec![step["change"][0].clone(); 64]);
        let report = review(json!([step])).unwrap();
        assert_eq!(report.recipients.len(), 64);
        assert_eq!(report.change.len(), 64);

        for field in ["inputs", "change", "displayOrder", "payments"] {
            let mut oversized = step.clone();
            oversized[field]
                .as_array_mut()
                .unwrap()
                .push(step[field][0].clone());
            assert_eq!(review(json!([oversized])).unwrap_err(), Invalid);
        }
        step["inputs"] = json!([]);
        assert_eq!(review(json!([step])).unwrap_err(), Invalid);
        step = payment();
        step["displayOrder"] = json!([]);
        step["payments"] = json!([]);
        assert_eq!(review(json!([step])).unwrap_err(), Invalid);
    }

    #[test]
    fn rejects_other_networks_unexpected_fields_and_mistyped_data() {
        let plan = json!({"network": "mainnet", "steps": [payment()]});
        for malformed in [
            json!({"network": "testnet", "steps": [payment()]}),
            json!({"network": "mainnet", "steps": [payment()], "memo": "fictional"}),
            json!({"network": "mainnet", "steps": [{"kind": "linked", "note": "fictional"}]}),
        ] {
            assert!(from_value::<WalletPlan>(malformed).is_err());
        }
        for path in ["/steps/0", "/steps/0/payments/0", "/steps/0/change/0"] {
            let mut extra = plan.clone();
            extra.pointer_mut(path).unwrap()["address"] = json!("fictional");
            assert!(from_value::<WalletPlan>(extra).is_err());
        }
        for index in [json!(-1), json!(0.5), json!("9"), Value::Null] {
            let mut bad = plan.clone();
            bad["steps"][0]["payments"][1]["index"] = index;
            assert!(from_value::<WalletPlan>(bad).is_err());
        }
    }
}
