//! Run with synthetic data only. Recompute the review for each proposed revision.
use quantum_core::proposal::{Pool::*, Proposal, assess_proposal};
fn main() {
    let revisions = [
        (Ironwood, Ironwood),
        (Sapling, Ironwood),
        (Ironwood, Transparent),
        (Unknown, Ironwood),
    ];
    let visible = revisions.map(|(from, to)| {
        let proposal = Proposal {
            inputs: vec![from],
            recipients: vec![to],
            change: vec![],
        };
        assess_proposal(&proposal)
            .expect("valid example")
            .recipients[0]
            .amount
    });
    println!("{}", serde_json::to_string(&visible).unwrap());
}
