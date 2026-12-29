//! Developer Alpha consumer contract. Keep this file portable to a downstream
//! crate with just quantum-core and serde_json, including the packaged SDK.
use quantum_core::proposal::{
    Assessment, Exposure, Payment, Pool, Proposal, Reason, Status, assess_proposal,
};
use quantum_core::recommendation::{
    Advantage, Comparison, Decision, MAX_CANDIDATES, PrivacyRecommendation, recommend_payment,
};
use quantum_core::review::{
    NoticeCode, NoticeScope, PaymentReview, PrivacyNotice, explain_assessment, review_payment,
};
use quantum_core::wallet::{
    IndexedPayment, WalletChange, WalletNetwork, WalletPlan, WalletPlanError, WalletStep,
    assess_wallet_plan, recommend_wallet_payment,
};
use quantum_core::{
    AddressInfo, Endpoint, Report, Scenario, Visibility, inspect_address, simulate,
};
use serde_json::{Value, from_value, json};

// Downstream callers can take function pointers and destructure public records
// exhaustively. Checking JSON alone would miss e.g. a u64 -> usize change.
const _: fn(&str) -> Option<AddressInfo> = inspect_address;
const _: fn(Scenario) -> Report = simulate;
const _: fn(&Proposal) -> Option<Assessment> = assess_proposal;
const _: fn(&Proposal) -> Option<PaymentReview> = review_payment;
const _: fn(&Assessment) -> Option<Vec<PrivacyNotice>> = explain_assessment;
const _: fn(&[Proposal]) -> Option<PrivacyRecommendation> = recommend_payment;
const _: fn(&WalletPlan) -> Result<Assessment, WalletPlanError> = assess_wallet_plan;
const _: fn(&[WalletPlan]) -> Result<PrivacyRecommendation, WalletPlanError> =
    recommend_wallet_payment;
const _: [(); 8] = [(); MAX_CANDIDATES];

macro_rules! record {
    ($name:ident { $($field:ident: $ty:ty),+ $(,)? }) => {
        const _: fn($name) = |value| {
            let _: &dyn std::fmt::Debug = &value;
            let $name { $($field),+ } = value;
            $(let _: $ty = $field;)+
        };
    };
}

record!(AddressInfo {
    network: &'static str,
    format: &'static str,
    receivers: Vec<&'static str>,
    has_metadata: bool,
});
record!(Scenario {
    from: Endpoint,
    to: Endpoint,
});
record!(Report {
    sender: Visibility,
    recipient: Visibility,
    amount: Visibility,
    fee: Visibility,
});
record!(Proposal {
    inputs: Vec<Pool>,
    recipients: Vec<Pool>,
    change: Vec<Pool>,
});
record!(Payment {
    address: Exposure,
    amount: Exposure,
    reason: Reason,
});
record!(Assessment {
    status: Status,
    sender: Exposure,
    recipients: Vec<Payment>,
    change: Vec<Exposure>,
    fee: Exposure,
});
record!(PrivacyNotice {
    scope: NoticeScope,
    code: NoticeCode,
    message: &'static str,
});
record!(PaymentReview {
    assessment: Assessment,
    notices: Vec<PrivacyNotice>,
});
record!(Comparison {
    left: usize,
    right: usize,
    left_advantages: Vec<Advantage>,
    right_advantages: Vec<Advantage>,
});
record!(PrivacyRecommendation {
    decision: Decision,
    recommended_index: Option<usize>,
    shortlist: Vec<usize>,
    message: &'static str,
    assessments: Vec<Assessment>,
    comparisons: Vec<Comparison>,
});
record!(WalletPlan {
    network: WalletNetwork,
    steps: Vec<WalletStep>,
});
record!(IndexedPayment {
    index: u64,
    pool: Pool,
});
record!(WalletChange {
    pool: Pool,
    ephemeral: bool,
});

// Wallet callers can copy classifications out of borrowed reports, compare
// codes, and clone indexed plans when preparing alternatives.
const _: fn() = || {
    fn classification<T: Copy + Eq + std::fmt::Debug>() {}
    classification::<Endpoint>();
    classification::<Pool>();
    classification::<Exposure>();
    classification::<NoticeScope>();
    classification::<NoticeCode>();
    classification::<Decision>();
    classification::<Advantage>();
    classification::<WalletPlanError>();

    fn row<T: Copy + std::fmt::Debug>() {}
    row::<WalletNetwork>();
    row::<IndexedPayment>();
    row::<WalletChange>();
    fn comparable<T: Eq>() {}
    comparable::<Visibility>();
    fn step<T: Clone + std::fmt::Debug>() {}
    step::<WalletStep>();
};

// The match catches added variants that break exhaustive downstream matches.
// Each test exercises only the Serde directions exposed by its type.
macro_rules! cases {
    ($name:ident { $($variant:ident => $wire:literal),+ $(,)? }) => {
        [$($name::$variant),+].map(|variant| {
            let _: &dyn std::fmt::Debug = &variant;
            let spelling = match variant {
                $($name::$variant => $wire),+
            };
            (variant, spelling)
        })
    };
}

#[test]
fn address_and_scenario_contracts() {
    // Public test vector also used by the decoder's unit tests.
    let address = "t1Hsc1LR8yKnbbe3twRp88p6vFfC5t7DLbs";
    assert_eq!(
        json!(inspect_address(address).unwrap()),
        json!({
            "network": "mainnet", "format": "transparent",
            "receivers": ["p2pkh"], "hasMetadata": false
        })
    );
    assert!(inspect_address("").is_none());
    for (endpoint, name) in cases!(Endpoint {
        Shielded => "shielded", Transparent => "transparent", PqTransparent => "pqTransparent",
    }) {
        assert_eq!(json!(endpoint), name);
        assert_eq!(from_value::<Endpoint>(json!(name)).unwrap(), endpoint);
    }
    for (visibility, name) in cases!(Visibility {
        Hidden => "hidden", Public => "public", Inferable => "inferable",
    }) {
        assert_eq!(json!(visibility), name);
    }
    let scenario = from_value(json!({"from": "pqTransparent", "to": "shielded"})).unwrap();
    assert_eq!(
        json!(simulate(scenario)),
        json!({"sender":"public", "recipient":"hidden", "amount":"inferable", "fee":"public"})
    );
    assert!(
        from_value::<Scenario>(json!({"from":"shielded", "to":"shielded", "extra":0})).is_err()
    );
}

#[test]
fn proposal_and_assessment_vocabulary() {
    for (pool, name) in cases!(Pool {
        Ironwood => "ironwood", Sapling => "sapling", Orchard => "orchard",
        Transparent => "transparent", PqTransparent => "pqTransparent",
        Shielded => "shielded", Unknown => "unknown",
    }) {
        assert_eq!(from_value::<Pool>(json!(name)).unwrap(), pool);
    }
    for (exposure, name) in cases!(Exposure {
        Hidden => "hidden", Public => "public", Inferable => "inferable", Unknown => "unknown",
    }) {
        assert_eq!(json!(exposure), name);
        assert_eq!(from_value::<Exposure>(json!(name)).unwrap(), exposure);
    }
    for (reason, name) in cases!(Reason {
        TransparentOutput => "transparentOutput", PoolTransfer => "poolTransfer",
        SamePool => "samePool", Shielding => "shielding", Complex => "complex",
        Incomplete => "incomplete", Restricted => "restricted",
    }) {
        assert_eq!(json!(reason), name);
        assert_eq!(json!(from_value::<Reason>(json!(name)).unwrap()), name);
    }
    for (status, name) in cases!(Status {
        Modeled => "modeled", Partial => "partial", Restricted => "restricted",
    }) {
        assert_eq!(json!(status), name);
        assert_eq!(json!(from_value::<Status>(json!(name)).unwrap()), name);
    }
}

#[test]
fn localization_codes_and_decisions() {
    for (code, name) in cases!(NoticeCode {
        RestrictedPlan => "restrictedPlan", PartialReview => "partialReview",
        PublicSender => "publicSender", UnknownSender => "unknownSender",
        PublicRecipient => "publicRecipient", UnknownRecipient => "unknownRecipient",
        PoolTransfer => "poolTransfer", Shielding => "shielding", SamePool => "samePool",
        UnknownAmount => "unknownAmount", PublicChange => "publicChange",
        UnknownChange => "unknownChange", PublicFee => "publicFee",
    }) {
        assert_eq!(json!(code), name);
    }
    for (decision, name) in cases!(Decision {
        Recommended => "recommended", Tie => "tie", Tradeoff => "tradeoff",
        Incomplete => "incomplete", Insufficient => "insufficient",
    }) {
        assert_eq!(json!(decision), name);
    }
}

#[test]
fn review_embeds_the_assessment_and_flattens_each_notice_scope() {
    let mut input = json!({
        "inputs":["transparent"], "recipients":["pqTransparent"], "change":["transparent"]
    });
    let proposal = from_value::<Proposal>(input.clone()).unwrap();
    input["extra"] = json!(0);
    assert!(from_value::<Proposal>(input).is_err());
    let expected = json!({
        "status":"modeled", "sender":"public", "fee":"public", "change":["public"],
        "recipients":[{"address":"public", "amount":"public", "reason":"transparentOutput"}]
    });
    assert_eq!(json!(assess_proposal(&proposal).unwrap()), expected);
    let assessment = from_value::<Assessment>(expected.clone()).unwrap();
    let notices = explain_assessment(&assessment).unwrap();
    let mut wire = Vec::new();
    for notice in &notices {
        let mut item = match notice.scope {
            NoticeScope::Transaction => json!({"scope":"transaction"}),
            NoticeScope::Recipient { index } => json!({"scope":"recipient", "index":index}),
            NoticeScope::Change { index } => json!({"scope":"change", "index":index}),
        };
        assert_eq!(json!(notice.scope), item);
        assert!(!notice.message.trim().is_empty());
        item["code"] = json!(notice.code);
        item["message"] = json!(notice.message);
        wire.push(item);
    }
    assert_eq!(
        notices
            .iter()
            .map(|n| (n.scope, n.code))
            .collect::<Vec<_>>(),
        [
            (NoticeScope::Transaction, NoticeCode::PublicSender),
            (
                NoticeScope::Recipient { index: 0_usize },
                NoticeCode::PublicRecipient
            ),
            (
                NoticeScope::Change { index: 0_usize },
                NoticeCode::PublicChange
            ),
            (NoticeScope::Transaction, NoticeCode::PublicFee),
        ]
    );
    assert_eq!(
        json!(review_payment(&proposal).unwrap()),
        json!({"assessment": expected, "notices": wire})
    );

    for path in ["", "/recipients/0"] {
        let mut extra = expected.clone();
        extra.pointer_mut(path).unwrap()["extra"] = json!(0);
        assert!(from_value::<Assessment>(extra).is_err());
    }
}

#[test]
fn invalid_proposals_and_contradictory_assessments_return_none() {
    let invalid = Proposal {
        inputs: vec![],
        recipients: vec![Pool::Ironwood],
        change: vec![],
    };
    assert!(assess_proposal(&invalid).is_none());
    assert!(review_payment(&invalid).is_none());
    let valid = Proposal {
        inputs: vec![Pool::Ironwood],
        recipients: vec![Pool::Ironwood],
        change: vec![],
    };
    let mut report = assess_proposal(&valid).unwrap();
    report.fee = Exposure::Hidden;
    assert!(explain_assessment(&report).is_none());
    assert!(recommend_payment(&[valid, invalid]).is_none());
}

#[test]
fn recommendation_keeps_tagged_advantages_and_nullable_index() {
    let plan = |pool| Proposal {
        inputs: vec![pool],
        recipients: vec![pool],
        change: vec![pool],
    };
    let public = || plan(Pool::Transparent);
    let private = || plan(Pool::Ironwood);
    let result = recommend_payment(&[public(), private()]).unwrap();
    assert!(!result.message.trim().is_empty());
    let advantages = [
        Advantage::Sender,
        Advantage::RecipientAddress { index: 0_usize },
        Advantage::RecipientAmount { index: 0_usize },
        Advantage::PublicChange,
    ];
    let fields = advantages.map(|field| match field {
        Advantage::Sender => json!({"field":"sender"}),
        Advantage::RecipientAddress { index } => json!({"field":"recipientAddress", "index":index}),
        Advantage::RecipientAmount { index } => json!({"field":"recipientAmount", "index":index}),
        Advantage::PublicChange => json!({"field":"publicChange"}),
    });
    assert_eq!(result.comparisons[0].right_advantages, advantages);
    assert_eq!(
        json!(result),
        json!({
            "decision":"recommended", "recommendedIndex":1, "shortlist":[1],
            "message":result.message,
            "assessments":[assess_proposal(&public()).unwrap(), assess_proposal(&private()).unwrap()],
            "comparisons":[{
                "left":0, "right":1, "leftAdvantages":[], "rightAdvantages":fields
            }]
        })
    );
    let tie = recommend_payment(&[private(), private()]).unwrap();
    assert_eq!(tie.decision, Decision::Tie);
    assert_eq!(json!(tie).get("recommendedIndex"), Some(&Value::Null));
}

const LAST_SAFE_INDEX: u64 = (1 << 53) - 1;

fn wallet(steps: Vec<WalletStep>) -> WalletPlan {
    WalletPlan {
        network: WalletNetwork::Mainnet,
        steps,
    }
}

fn payment(pool: Pool, ephemeral: bool) -> WalletStep {
    WalletStep::Payment {
        inputs: vec![Pool::Ironwood],
        display_order: vec![LAST_SAFE_INDEX, 2],
        payments: vec![
            IndexedPayment { index: 2, pool },
            IndexedPayment {
                index: LAST_SAFE_INDEX,
                pool,
            },
        ],
        change: vec![WalletChange {
            pool: Pool::Ironwood,
            ephemeral,
        }],
    }
}

fn indexed_plan() -> Value {
    json!({
        "network":"mainnet",
        "steps":[{
            "kind":"payment", "inputs":["ironwood"], "displayOrder":[LAST_SAFE_INDEX, 2],
            "payments":[{"index":2, "pool":"transparent"}, {"index":LAST_SAFE_INDEX,"pool":"ironwood"}],
            "change":[{"pool":"ironwood","ephemeral":false}]
        }]
    })
}

#[test]
fn wallet_rejects_unexpected_fields_at_every_level() {
    for path in ["", "/steps/0", "/steps/0/payments/0", "/steps/0/change/0"] {
        let mut extra = indexed_plan();
        extra.pointer_mut(path).unwrap()["extra"] = json!(0);
        assert!(from_value::<WalletPlan>(extra).is_err(), "path {path}");
    }
    let mut other_network = indexed_plan();
    other_network["network"] = json!("testnet");
    assert!(from_value::<WalletPlan>(other_network).is_err());
    let mut unsafe_index = indexed_plan();
    unsafe_index["steps"][0]["displayOrder"][0] = json!(LAST_SAFE_INDEX + 1);
    unsafe_index["steps"][0]["payments"][1]["index"] = json!(LAST_SAFE_INDEX + 1);
    let plan = from_value::<WalletPlan>(unsafe_index).unwrap();
    assert_eq!(
        assess_wallet_plan(&plan).unwrap_err(),
        WalletPlanError::Invalid
    );
}

#[test]
fn wallet_uses_display_positions_and_original_candidate_indices() {
    let mut input = indexed_plan();
    let plan = from_value::<WalletPlan>(input.clone()).unwrap();
    let WalletNetwork::Mainnet = plan.network;
    match &plan.steps[0] {
        WalletStep::Payment {
            inputs,
            display_order,
            payments,
            change,
        } => {
            let _: &Vec<Pool> = inputs;
            let _: &Vec<u64> = display_order;
            let _: &Vec<IndexedPayment> = payments;
            let _: &Vec<WalletChange> = change;
        }
        WalletStep::Internal {} | WalletStep::Linked {} => panic!("expected payment"),
    }
    let assessment = assess_wallet_plan(&plan).unwrap();
    assert_eq!(assessment.recipients[0].address, Exposure::Hidden);
    assert_eq!(assessment.recipients[1].address, Exposure::Public);
    let notices = explain_assessment(&assessment).unwrap();
    assert!(
        notices
            .iter()
            .any(|n| n.scope == NoticeScope::Recipient { index: 1 }
                && n.code == NoticeCode::PublicRecipient)
    );

    input["steps"][0]["payments"][1]["pool"] = json!("transparent");
    input["steps"][0]["payments"]
        .as_array_mut()
        .unwrap()
        .reverse();
    let public = from_value::<WalletPlan>(input.clone()).unwrap();
    let restricted = wallet(vec![payment(Pool::Orchard, false)]);
    let private = wallet(vec![payment(Pool::Ironwood, false)]);
    let result = recommend_wallet_payment(&[public, restricted, private.clone()]).unwrap();
    assert_eq!(result.recommended_index, Some(2));
    assert_eq!(result.shortlist, [2]);
    assert_eq!(result.assessments.len(), 3);
    assert!(matches!(result.assessments[1].status, Status::Restricted));
    assert_eq!(result.comparisons.len(), 1);
    let pair = &result.comparisons[0];
    assert_eq!((pair.left, pair.right), (0, 2));
    assert_eq!(
        pair.right_advantages,
        [
            Advantage::RecipientAddress { index: 0 },
            Advantage::RecipientAmount { index: 0 },
            Advantage::RecipientAddress { index: 1 },
            Advantage::RecipientAmount { index: 1 },
        ]
    );
    input["steps"][0]["displayOrder"] = json!([2, LAST_SAFE_INDEX]);
    let reordered = from_value::<WalletPlan>(input).unwrap();
    assert_eq!(
        recommend_wallet_payment(&[private, reordered]).unwrap_err(),
        WalletPlanError::Invalid
    );
}

#[test]
fn wallet_failures_keep_their_typed_errors() {
    use WalletPlanError::*;
    let step = || payment(Pool::Ironwood, false);
    for expected in [Invalid, MultiStep, Linked, Internal, Ephemeral] {
        let steps = match expected {
            Invalid => vec![],
            MultiStep => vec![step(), step()],
            Linked => vec![from_value(json!({"kind":"linked"})).unwrap()],
            Internal => vec![from_value(json!({"kind":"internal"})).unwrap()],
            Ephemeral => vec![payment(Pool::Ironwood, true)],
        };
        let invalid = wallet(steps);
        let error = assess_wallet_plan(&invalid).unwrap_err();
        assert_eq!(error, expected);
        let diagnostic: &dyn std::error::Error = &error;
        assert!(!diagnostic.to_string().is_empty());
        assert_eq!(
            recommend_wallet_payment(&[wallet(vec![step()]), invalid]).unwrap_err(),
            expected
        );
    }
}
