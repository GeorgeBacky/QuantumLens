//! Offline visibility rules for a single hypothetical Zcash payment.
//! No wallet state, keys, transaction construction or network access.
mod address;
pub mod proposal;
pub mod recommendation;
pub mod review;
pub mod wallet;
pub use address::{AddressInfo, inspect_address};
use serde::{Deserialize, Serialize};

#[derive(Debug, Copy, Clone, PartialEq, Eq, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum Endpoint {
    Shielded,
    Transparent,
    PqTransparent,
}

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Scenario {
    pub from: Endpoint,
    pub to: Endpoint,
}

#[derive(Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum Visibility {
    Hidden,
    Public,
    Inferable,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Report {
    pub sender: Visibility,
    pub recipient: Visibility,
    pub amount: Visibility,
    pub fee: Visibility,
}

/// Public-chain observer. Assumes one recipient, one source type, same-pool
/// shielded payments and no additional public outputs or intermediate hops.
pub fn simulate(scenario: Scenario) -> Report {
    use Endpoint::Shielded;
    use Visibility::*;
    let private_input = scenario.from == Shielded;
    let private_output = scenario.to == Shielded;
    Report {
        sender: if private_input { Hidden } else { Public },
        recipient: if private_output { Hidden } else { Public },
        amount: match (private_input, private_output) {
            (_, false) => Public,
            // The individual note is encrypted, but net shielding is visible.
            (false, true) => Inferable,
            (true, true) => Hidden,
        },
        fee: Public,
    }
}

#[cfg(target_arch = "wasm32")]
mod bindings {
    use super::*;
    use wasm_bindgen::prelude::*;

    #[wasm_bindgen]
    pub fn simulate_json(input: &str) -> Option<String> {
        let scenario = serde_json::from_str(input).ok()?;
        serde_json::to_string(&simulate(scenario)).ok()
    }

    #[wasm_bindgen]
    pub fn assess_json(input: &str) -> Option<String> {
        let summary = serde_json::from_str(input).ok()?;
        serde_json::to_string(&proposal::assess_proposal(&summary)?).ok()
    }

    #[wasm_bindgen]
    pub fn explain_json(input: &str) -> Option<String> {
        let report = serde_json::from_str(input).ok()?;
        serde_json::to_string(&review::explain_assessment(&report)?).ok()
    }

    #[wasm_bindgen]
    pub fn recommend_json(input: &str) -> Option<String> {
        let plans: Vec<proposal::Proposal> = serde_json::from_str(input).ok()?;
        serde_json::to_string(&recommendation::recommend_payment(&plans)?).ok()
    }

    #[wasm_bindgen]
    pub fn inspect_json(input: &str) -> Option<String> {
        serde_json::to_string(&inspect_address(input)?).ok()
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use Endpoint::*;
    use Visibility::*;

    #[test]
    fn shielded_payment() {
        let report = simulate(Scenario {
            from: Shielded,
            to: Shielded,
        });
        assert_eq!(report.sender, Hidden);
        assert_eq!(report.recipient, Hidden);
        assert_eq!(report.amount, Hidden);
        assert_eq!(report.fee, Public);
    }

    #[test]
    fn pq_is_still_transparent() {
        for public in [Transparent, PqTransparent] {
            let out = simulate(Scenario {
                from: Shielded,
                to: public,
            });
            assert_eq!(out.recipient, Public);
            assert_eq!(out.amount, Public);
            let back = simulate(Scenario {
                from: public,
                to: Shielded,
            });
            assert_eq!(back.sender, Public);
            assert_eq!(back.amount, Inferable);
        }
    }

    #[test]
    fn rejects_unknown_scenarios() {
        assert!(serde_json::from_str::<Scenario>(r#"{"from":"invalid","to":"shielded"}"#).is_err());
    }
}
