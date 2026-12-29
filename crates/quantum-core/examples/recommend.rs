//! Fictional alternatives for one payment. Never log real payment plans or results.
use quantum_core::proposal::{Pool, Pool::*, Proposal};
use quantum_core::recommendation::{Decision, recommend_payment};

fn plan(source: Pool, recipient: Pool) -> Proposal {
    Proposal {
        inputs: vec![source],
        recipients: vec![recipient],
        change: vec![],
    }
}

fn main() {
    // The wallet must verify intent, recipients, amounts and fees separately.
    let direct = || plan(Ironwood, Ironwood);
    let crossing = || plan(Sapling, Ironwood);
    let restricted = || plan(Ironwood, Orchard);
    for (plans, expected, index) in [
        (vec![crossing(), direct()], Decision::Recommended, Some(1)),
        (
            vec![plan(Transparent, Ironwood), plan(Ironwood, Transparent)],
            Decision::Tradeoff,
            None,
        ),
        (
            vec![crossing(), plan(Orchard, Ironwood)],
            Decision::Tie,
            None,
        ),
        (
            vec![plan(Unknown, Ironwood), direct()],
            Decision::Incomplete,
            None,
        ),
        (vec![direct(), restricted()], Decision::Insufficient, None),
        // An excluded option still occupies its original position.
        (
            vec![crossing(), restricted(), direct()],
            Decision::Recommended,
            Some(2),
        ),
    ] {
        let result = recommend_payment(&plans).expect("valid synthetic plans");
        assert_eq!(result.decision, expected);
        assert_eq!(result.recommended_index, index);
        println!("{:?} · {}", result.decision, result.message);
        if let Some(i) = result.recommended_index {
            println!("  Review option {} in the wallet.", i + 1);
        }
    }
}
