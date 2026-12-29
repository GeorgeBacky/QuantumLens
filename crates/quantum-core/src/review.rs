//! Wallet-facing explanations of the existing on-chain visibility model.
//! Codes are for localization. Only display messages for the current draft.
use crate::proposal::{Assessment, Exposure, Proposal, Reason, Status, assess_proposal};
use serde::Serialize;

#[derive(Clone, Copy, Debug, Eq, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum NoticeCode {
    RestrictedPlan,
    PartialReview,
    PublicSender,
    UnknownSender,
    PublicRecipient,
    UnknownRecipient,
    PoolTransfer,
    Shielding,
    SamePool,
    UnknownAmount,
    PublicChange,
    UnknownChange,
    PublicFee,
}

/// Recipient indices follow the assessment's display order. Change has its own indices.
#[derive(Clone, Copy, Debug, Eq, PartialEq, Serialize)]
#[serde(tag = "scope", rename_all = "camelCase")]
pub enum NoticeScope {
    Transaction,
    Recipient { index: usize },
    Change { index: usize },
}

#[derive(Debug, Serialize)]
pub struct PrivacyNotice {
    #[serde(flatten)]
    pub scope: NoticeScope,
    pub code: NoticeCode,
    pub message: &'static str,
}

#[derive(Debug, Serialize)]
pub struct PaymentReview {
    pub assessment: Assessment,
    pub notices: Vec<PrivacyNotice>,
}

use NoticeCode::*;
use NoticeScope::*;

fn notice(scope: NoticeScope, code: NoticeCode) -> PrivacyNotice {
    let message = match code {
        RestrictedPlan => {
            "This plan conflicts with a pool rule in the model. Check the payment and change in your wallet before continuing."
        }
        PartialReview => {
            "This review covers only part of the payment. Check the full plan in your wallet."
        }
        PublicSender => "At least one address used to fund this payment is public.",
        UnknownSender => "We cannot tell whether a funding address will be public.",
        PublicRecipient => {
            "Anyone can see this recipient’s address and the amount on the blockchain."
        }
        UnknownRecipient => {
            "We cannot tell whether this recipient’s address or amount will be visible."
        }
        PoolTransfer => {
            "The recipient’s address is hidden, but the change in pool balances can reveal the amount."
        }
        Shielding => {
            "The recipient’s address is hidden, but the public funds entering the shielded pool can reveal the amount."
        }
        SamePool => {
            "This payment stays in one shielded pool. The recipient’s address and amount are hidden on the blockchain."
        }
        UnknownAmount => {
            "The recipient’s address is hidden. We cannot tell whether someone could infer the amount."
        }
        PublicChange => "The address receiving this change is public.",
        UnknownChange => "We cannot tell whether this change address will be public.",
        PublicFee => "The transaction fee is public.",
    };
    PrivacyNotice {
        scope,
        code,
        message,
    }
}

/// Review a single pool-only proposal. A review never authorizes a transfer.
pub fn review_payment(proposal: &Proposal) -> Option<PaymentReview> {
    let assessment = assess_proposal(proposal)?;
    let notices = explain_assessment(&assessment)?;
    Some(PaymentReview {
        assessment,
        notices,
    })
}

/// Explain a current SDK assessment. Reject contradictory fields instead of
/// turning an invalid row into reassurance. This cannot authenticate a report.
pub fn explain_assessment(report: &Assessment) -> Option<Vec<PrivacyNotice>> {
    use Exposure::*;
    use Reason as R;
    if !(1..=64).contains(&report.recipients.len())
        || report.change.len() > 64
        || report.fee != Public
        || report.sender == Inferable
        || report.change.contains(&Inferable)
        || report.recipients.iter().any(|r| r.address == Inferable)
    {
        return None;
    }
    if matches!(report.status, Status::Restricted) {
        return report
            .recipients
            .iter()
            .all(|r| matches!(r.reason, R::Restricted) && r.amount == Unknown)
            .then(|| vec![notice(Transaction, RestrictedPlan)]);
    }

    let partial = matches!(report.status, Status::Partial);
    let mut notices = Vec::new();
    if partial {
        notices.push(notice(Transaction, PartialReview));
    }
    match report.sender {
        Public => notices.push(notice(Transaction, PublicSender)),
        Unknown if partial => notices.push(notice(Transaction, UnknownSender)),
        Hidden => (),
        _ => return None,
    }

    // Only the engine can classify a payment. Map its reason to copy and
    // verify the accompanying fields before making a claim about a row.
    let one = report.recipients.len() == 1;
    let hidden_change = report.change.iter().all(|&c| c == Hidden);
    let same_pool = report
        .recipients
        .iter()
        .all(|r| matches!(r.reason, R::SamePool));
    for (index, row) in report.recipients.iter().enumerate() {
        let code = match (&row.reason, row.address, row.amount) {
            (R::TransparentOutput, Public, Public) => PublicRecipient,
            (R::PoolTransfer, Hidden, Inferable)
                if one && report.sender == Hidden && hidden_change =>
            {
                PoolTransfer
            }
            (R::Shielding, Hidden, Inferable)
                if one && report.sender == Public && report.change.iter().all(|&c| c == Public) =>
            {
                Shielding
            }
            (R::SamePool, Hidden, Hidden)
                if same_pool && report.sender == Hidden && hidden_change && !partial =>
            {
                SamePool
            }
            (R::Incomplete, Unknown, Unknown) if partial => UnknownRecipient,
            (R::Incomplete | R::Complex, Hidden, Unknown) if partial => UnknownAmount,
            _ => return None,
        };
        notices.push(notice(Recipient { index }, code));
    }
    for (index, &exposure) in report.change.iter().enumerate() {
        let code = match exposure {
            Public => PublicChange,
            Unknown if partial => UnknownChange,
            Hidden => continue,
            _ => return None,
        };
        notices.push(notice(Change { index }, code));
    }
    notices.push(notice(Transaction, PublicFee));
    Some(notices)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::proposal::Pool::*;

    #[test]
    fn explains_every_small_plan_without_overriding_the_engine() {
        let pools = [
            Ironwood,
            Sapling,
            Orchard,
            Transparent,
            PqTransparent,
            Shielded,
            Unknown,
        ];
        let mut lists = Vec::new();
        for a in pools {
            lists.push(vec![a]);
            for b in pools {
                lists.push(vec![a, b]);
            }
        }
        for inputs in &lists {
            for recipients in &lists {
                for change in std::iter::once(None).chain(pools.map(Some)) {
                    let plan = Proposal {
                        inputs: inputs.clone(),
                        recipients: recipients.clone(),
                        change: change.into_iter().collect(),
                    };
                    let review = review_payment(&plan).expect("a valid assessment must have copy");
                    if matches!(review.assessment.status, Status::Restricted) {
                        assert_eq!(review.notices.len(), 1);
                        assert_eq!(review.notices[0].code, RestrictedPlan);
                    } else {
                        assert_eq!(review.notices.last().unwrap().code, PublicFee);
                        assert_eq!(
                            review.notices[0].code == PartialReview,
                            matches!(review.assessment.status, Status::Partial)
                        );
                        let rows = review.notices.iter().filter_map(|n| match n.scope {
                            Recipient { index } => Some(index),
                            _ => None,
                        });
                        assert!(rows.eq(0..recipients.len()));
                    }
                }
            }
        }
    }

    #[test]
    fn serialized_notices_use_separate_zero_based_row_indices() {
        let review = review_payment(&Proposal {
            inputs: vec![Transparent],
            recipients: vec![Ironwood],
            change: vec![Transparent],
        })
        .unwrap();
        let json = serde_json::to_value(review).unwrap();
        let notices = &json["notices"];
        assert_eq!(notices[0]["scope"], "transaction");
        assert!(notices[0].get("index").is_none());
        assert_eq!(notices[1]["code"], "shielding");
        assert_eq!(notices[1]["scope"], "recipient");
        assert_eq!(notices[1]["index"], 0);
        assert_eq!(notices[2]["scope"], "change");
        assert_eq!(notices[2]["index"], 0);
        assert_eq!(notices[3]["code"], "publicFee");
    }
}
