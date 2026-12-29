//! Compare wallet-provided alternatives for the same payment. The wallet verifies
//! payment identity and row order. The SDK sees only the pool categories.
use crate::proposal::{Assessment, Exposure, Proposal, Status, assess_proposal};
use serde::Serialize;
use std::cmp::Ordering;

pub const MAX_CANDIDATES: usize = 8;

#[derive(Clone, Copy, Debug, Eq, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum Decision {
    Recommended,
    Tie,
    Tradeoff,
    Incomplete,
    Insufficient,
}

impl Decision {
    fn message(self, candidate_count: usize, comparisons: &[Comparison]) -> &'static str {
        // A single modeled pair can remain after excluding restricted plans.
        // "The other option" is unambiguous only for two submitted candidates.
        if let (2, [pair]) = (candidate_count, comparisons) {
            use Advantage::*;
            let a = pair.left_advantages.as_slice();
            let b = pair.right_advantages.as_slice();
            if self == Self::Recommended {
                match if a.is_empty() { b } else { a } {
                    [Sender] => {
                        return "The recommended option hides the funding address. The other option exposes at least one funding address.";
                    }
                    [RecipientAmount { .. }] => {
                        return "The recommended option hides the payment amount. With the other option, someone can work it out from public information.";
                    }
                    [RecipientAddress { .. }] => {
                        return "The recommended option hides the recipient’s address. The amount is still public or can be inferred.";
                    }
                    [RecipientAddress { index: a }, RecipientAmount { index: b }] if a == b => {
                        return "The recommended option hides both the recipient’s address and the amount. The other option makes both public.";
                    }
                    [PublicChange] => {
                        return "The recommended option sends change to fewer public outputs.";
                    }
                    _ => {}
                }
            }
            if self == Self::Tradeoff
                && matches!(
                    (a, b),
                    ([Sender], [RecipientAddress { .. }]) | ([RecipientAddress { .. }], [Sender])
                )
            {
                return "One option hides the funding address. The other hides the recipient’s address. Both expose the amount.";
            }
        }
        match self {
            Self::Recommended => {
                "Of the options the model can compare, one reveals less on the blockchain without exposing more in any field we checked. Review it in your wallet."
            }
            Self::Tie => "The model finds no privacy advantage between the shortlisted options.",
            Self::Tradeoff => {
                "The shortlisted options hide different details. Compare what each reveals before you choose."
            }
            Self::Incomplete => {
                "The model covers only part of at least one option. Check the full plans in your wallet."
            }
            Self::Insufficient => {
                "Fewer than two options remain after excluding plans that conflict with a modeled pool rule."
            }
        }
    }
}

/// Recipient indices follow the wallet's display order. Public change compares
/// the number of visible change outputs, independently of their order.
#[derive(Clone, Copy, Debug, Eq, PartialEq, Serialize)]
#[serde(tag = "field", rename_all = "camelCase")]
pub enum Advantage {
    Sender,
    RecipientAddress { index: usize },
    RecipientAmount { index: usize },
    PublicChange,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Comparison {
    pub left: usize,
    pub right: usize,
    pub left_advantages: Vec<Advantage>,
    pub right_advantages: Vec<Advantage>,
}

/// Candidate indices always refer to the original slice, including when a
/// restricted option is excluded. All assessments stay in their original order.
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PrivacyRecommendation {
    pub decision: Decision,
    pub recommended_index: Option<usize>,
    pub shortlist: Vec<usize>,
    pub message: &'static str,
    pub assessments: Vec<Assessment>,
    pub comparisons: Vec<Comparison>,
}

fn compare(assessments: &[Assessment], left: usize, right: usize) -> Comparison {
    let a = &assessments[left];
    let b = &assessments[right];
    let mut comparison = Comparison {
        left,
        right,
        left_advantages: Vec::new(),
        right_advantages: Vec::new(),
    };
    let mut record = |field, order| match order {
        Ordering::Less => comparison.left_advantages.push(field),
        Ordering::Greater => comparison.right_advantages.push(field),
        Ordering::Equal => (),
    };
    // Both public and inferable amounts are exposed. Fees are always public.
    let exposure = |x, y| (x != Exposure::Hidden).cmp(&(y != Exposure::Hidden));
    record(Advantage::Sender, exposure(a.sender, b.sender));
    for (index, (x, y)) in a.recipients.iter().zip(&b.recipients).enumerate() {
        record(
            Advantage::RecipientAddress { index },
            exposure(x.address, y.address),
        );
        record(
            Advantage::RecipientAmount { index },
            exposure(x.amount, y.amount),
        );
    }
    let public_change = |report: &Assessment| {
        report
            .change
            .iter()
            .filter(|&&c| c == Exposure::Public)
            .count()
    };
    record(
        Advantage::PublicChange,
        public_change(a).cmp(&public_change(b)),
    );
    comparison
}

fn rank(assessments: &[Assessment]) -> (Decision, Vec<usize>, Vec<Comparison>) {
    if assessments
        .iter()
        .any(|a| matches!(a.status, Status::Partial))
    {
        return (Decision::Incomplete, vec![], vec![]);
    }
    let modeled: Vec<_> = assessments
        .iter()
        .enumerate()
        .filter_map(|(i, a)| matches!(a.status, Status::Modeled).then_some(i))
        .collect();
    if modeled.len() < 2 {
        return (Decision::Insufficient, vec![], vec![]);
    }

    let mut shortlist = modeled.clone();
    let mut comparisons = Vec::new();
    for (position, &left) in modeled.iter().enumerate() {
        for &right in &modeled[position + 1..] {
            let pair = compare(assessments, left, right);
            // Only remove an option when its peer improves at least one field
            // and worsens none. Still include every modeled pair in the report.
            match (
                pair.left_advantages.is_empty(),
                pair.right_advantages.is_empty(),
            ) {
                (true, false) => shortlist.retain(|&i| i != left),
                (false, true) => shortlist.retain(|&i| i != right),
                _ => (),
            }
            comparisons.push(pair);
        }
    }
    let decision = if shortlist.len() == 1 {
        Decision::Recommended
    } else if comparisons.iter().any(|pair| {
        shortlist.contains(&pair.left)
            && shortlist.contains(&pair.right)
            && !pair.left_advantages.is_empty()
            && !pair.right_advantages.is_empty()
    }) {
        Decision::Tradeoff
    } else {
        Decision::Tie
    };
    (decision, shortlist, comparisons)
}

/// Compare 2–8 proposals for one mainnet payment. The wallet must verify that
/// every candidate pays the same recipients the same amounts in display order.
/// Invalid proposals or different row counts return `None`. A recommendation
/// describes the model's on-chain visibility only and never authorizes payment.
///
/// ```
/// use quantum_core::proposal::{Pool::*, Proposal};
/// use quantum_core::recommendation::{Decision, recommend_payment};
///
/// let plan = |source| Proposal {
///     inputs: vec![source], recipients: vec![Ironwood], change: vec![],
/// };
/// let review = recommend_payment(&[plan(Sapling), plan(Ironwood)]).unwrap();
/// assert_eq!(review.decision, Decision::Recommended);
/// assert_eq!(review.recommended_index, Some(1));
/// ```
pub fn recommend_payment(candidates: &[Proposal]) -> Option<PrivacyRecommendation> {
    if !(2..=MAX_CANDIDATES).contains(&candidates.len())
        || candidates
            .iter()
            .any(|p| p.recipients.len() != candidates[0].recipients.len())
    {
        return None;
    }
    let assessments = candidates
        .iter()
        .map(assess_proposal)
        .collect::<Option<Vec<_>>>()?;
    let (decision, shortlist, comparisons) = rank(&assessments);
    Some(PrivacyRecommendation {
        decision,
        recommended_index: (decision == Decision::Recommended).then(|| shortlist[0]),
        shortlist,
        message: decision.message(candidates.len(), &comparisons),
        assessments,
        comparisons,
    })
}

#[cfg(test)]
mod tests {
    use super::{Advantage::*, *};
    use crate::proposal::{Pool, Pool::*};
    use serde_json::json;

    fn plan(from: Pool, to: Pool) -> Proposal {
        Proposal {
            inputs: vec![from],
            recipients: vec![to],
            change: vec![],
        }
    }

    #[test]
    fn explains_the_contrast_in_either_order_without_choosing_on_tradeoffs() {
        let plans = [plan(Sapling, Ironwood), plan(Ironwood, Ironwood)];
        let result = recommend_payment(&plans).unwrap();
        assert!(result.message.contains("hides the payment amount"));
        let other =
            recommend_payment(&[plan(Ironwood, Ironwood), plan(Sapling, Ironwood)]).unwrap();
        assert_eq!(other.message, result.message);
        let trade =
            recommend_payment(&[plan(Transparent, Ironwood), plan(Ironwood, Transparent)]).unwrap();
        assert_eq!(trade.decision, Decision::Tradeoff);
        assert!(trade.message.contains("Both expose the amount"));
    }

    #[test]
    fn requires_two_to_eight_valid_proposals_with_matching_row_counts() {
        let plans: Vec<_> = (0..9).map(|_| plan(Ironwood, Ironwood)).collect();
        for count in [0, 1, 9] {
            assert!(recommend_payment(&plans[..count]).is_none());
        }
        let result = recommend_payment(&plans[..8]).unwrap();
        assert_eq!(result.shortlist, (0..8).collect::<Vec<_>>());
        assert_eq!(result.comparisons.len(), 28);
        let mut bad = plan(Ironwood, Ironwood);
        bad.recipients.push(Ironwood);
        assert!(recommend_payment(&[plan(Ironwood, Ironwood), bad]).is_none());
        for count in [0, 65] {
            let mut bad = plan(Ironwood, Ironwood);
            bad.inputs = vec![Ironwood; count];
            assert!(recommend_payment(&[plan(Unknown, Ironwood), bad]).is_none());
        }
    }

    #[test]
    fn incomplete_overrides_otherwise_comparable_or_insufficient_plans() {
        let candidates = [
            plan(Unknown, Ironwood),
            plan(Ironwood, Orchard),
            plan(Ironwood, Ironwood),
            plan(Sapling, Ironwood),
        ];
        for choices in [&candidates[..2], &candidates[..], &candidates[1..3]] {
            let result = recommend_payment(choices).unwrap();
            let expected = if choices[0].inputs == [Unknown] {
                Decision::Incomplete
            } else {
                Decision::Insufficient
            };
            assert_eq!(result.decision, expected);
            assert_eq!(result.assessments.len(), choices.len());
            assert!(!result.message.is_empty());
            assert!(result.shortlist.is_empty());
            assert!(result.comparisons.is_empty());
            assert!(result.recommended_index.is_none());
        }
    }

    #[test]
    fn restricted_plans_do_not_renumber_candidates_or_hide_modeled_pairs() {
        let result = recommend_payment(&[
            plan(Transparent, Transparent),
            plan(Ironwood, Orchard),
            plan(Ironwood, Ironwood),
            plan(Sapling, Ironwood),
        ])
        .unwrap();
        assert_eq!(result.decision, Decision::Recommended);
        assert_eq!(result.recommended_index, Some(2));
        assert_eq!(result.shortlist, [2]);
        assert!(matches!(result.assessments[1].status, Status::Restricted));
        let pairs: Vec<_> = result
            .comparisons
            .iter()
            .map(|p| (p.left, p.right))
            .collect();
        assert_eq!(pairs, [(0, 2), (0, 3), (2, 3)]);
        assert_eq!(
            result.comparisons[2].left_advantages,
            [RecipientAmount { index: 0 }]
        );
    }

    #[test]
    fn summaries_acknowledge_the_modeled_subset_after_exclusions() {
        let result = recommend_payment(&[
            plan(Sapling, Ironwood),
            plan(Ironwood, Orchard),
            plan(Ironwood, Ironwood),
        ])
        .unwrap();
        assert_eq!(result.recommended_index, Some(2));
        assert_eq!(result.comparisons.len(), 1);
        assert!(result.message.contains("options the model can compare"));

        let trade = recommend_payment(&[
            plan(Ironwood, Orchard),
            plan(Transparent, Ironwood),
            plan(Ironwood, Transparent),
        ])
        .unwrap();
        assert_eq!(trade.decision, Decision::Tradeoff);
        assert_eq!(trade.shortlist, [1, 2]);
        assert!(trade.message.contains("shortlisted options"));
    }

    #[test]
    fn preserves_row_order_and_compares_every_field_in_the_wire_format() {
        let mut private = plan(Ironwood, Ironwood);
        private.recipients.push(Ironwood);
        let mut public = plan(Transparent, Transparent);
        public.recipients.push(PqTransparent);
        public.change.push(Transparent);
        let result = recommend_payment(&[private, public]).unwrap();
        let wire = serde_json::to_value(result).unwrap();
        assert_eq!(wire["recommendedIndex"], 0);
        assert_eq!(wire["decision"], "recommended");
        assert_eq!(
            wire["comparisons"],
            json!([{
                "left": 0, "right": 1,
                "leftAdvantages": [
                    {"field": "sender"},
                    {"field": "recipientAddress", "index": 0},
                    {"field": "recipientAmount", "index": 0},
                    {"field": "recipientAddress", "index": 1},
                    {"field": "recipientAmount", "index": 1},
                    {"field": "publicChange"}
                ],
                "rightAdvantages": []
            }])
        );
    }

    #[test]
    fn public_and_inferable_amounts_are_equally_exposed_in_a_tradeoff() {
        let result = recommend_payment(&[
            plan(Transparent, Ironwood),
            plan(Ironwood, Transparent),
            plan(Transparent, Transparent),
            plan(Transparent, Ironwood),
        ])
        .unwrap();
        assert_eq!(result.decision, Decision::Tradeoff);
        assert_eq!(result.recommended_index, None);
        assert_eq!(result.shortlist, [0, 1, 3]);
        assert_eq!(
            result.comparisons[0].left_advantages,
            [RecipientAddress { index: 0 }]
        );
        assert_eq!(result.comparisons[0].right_advantages, [Sender]);
    }

    #[test]
    fn conflicting_dominated_options_do_not_break_a_tie_at_the_top() {
        let result = recommend_payment(&[
            plan(Ironwood, Ironwood),
            plan(Transparent, Ironwood),
            plan(Ironwood, Transparent),
            plan(Ironwood, Ironwood),
        ])
        .unwrap();
        assert_eq!(result.decision, Decision::Tie);
        assert_eq!(result.shortlist, [0, 3]);
        assert_eq!(result.recommended_index, None);
    }

    #[test]
    fn counts_public_change_without_pairing_change_rows() {
        let with_change = |change| Proposal {
            change,
            ..plan(Ironwood, Transparent)
        };
        let result = recommend_payment(&[
            with_change(vec![Ironwood, Transparent]),
            with_change(vec![Transparent, PqTransparent]),
            with_change(vec![PqTransparent, Ironwood, Ironwood]),
        ])
        .unwrap();
        assert_eq!(result.decision, Decision::Tie);
        assert_eq!(result.shortlist, [0, 2]);
        assert_eq!(result.comparisons[0].left_advantages, [PublicChange]);
        assert_eq!(result.comparisons[2].right_advantages, [PublicChange]);
    }
}
