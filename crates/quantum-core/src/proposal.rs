//! A wallet supplies classes only, for one proposed mainnet transaction.
//! No amounts or identifiers. Not a consensus or wallet capability check.
use Pool::*;
use serde::{Deserialize, Serialize};

#[derive(Clone, Copy, PartialEq, Eq, Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Pool {
    Ironwood,
    Sapling,
    Orchard,
    Transparent,
    PqTransparent,
    Shielded,
    Unknown,
}

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Proposal {
    pub inputs: Vec<Pool>,
    pub recipients: Vec<Pool>,
    pub change: Vec<Pool>,
}

#[derive(Clone, Copy, Debug, Deserialize, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub enum Exposure {
    Hidden,
    Public,
    Inferable,
    Unknown,
}

#[derive(Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum Reason {
    TransparentOutput,
    PoolTransfer,
    SamePool,
    Shielding,
    Complex,
    Incomplete,
    Restricted,
}

#[derive(Debug, Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
pub struct Payment {
    pub address: Exposure,
    pub amount: Exposure,
    pub reason: Reason,
}

#[derive(Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum Status {
    Modeled,
    Partial,
    Restricted,
}

#[derive(Debug, Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
pub struct Assessment {
    pub status: Status,
    pub sender: Exposure,
    pub recipients: Vec<Payment>,
    pub change: Vec<Exposure>,
    pub fee: Exposure,
}

fn address(pool: Pool) -> Exposure {
    match pool {
        Transparent | PqTransparent => Exposure::Public,
        Unknown => Exposure::Unknown,
        _ => Exposure::Hidden,
    }
}

fn unspecified(pool: &Pool) -> bool {
    matches!(pool, Unknown | Shielded)
}

impl Proposal {
    fn amount(&self, to: Pool, restricted: bool) -> (Exposure, Reason) {
        use Exposure::{Hidden, Inferable, Public};
        if restricted {
            return (Exposure::Unknown, Reason::Restricted);
        }
        if address(to) == Public {
            return (Public, Reason::TransparentOutput);
        }
        if self
            .inputs
            .iter()
            .chain(&self.recipients)
            .chain(&self.change)
            .any(unspecified)
        {
            return (Exposure::Unknown, Reason::Incomplete);
        }
        let from = self.inputs[0];
        let single_source = self.inputs.iter().all(|p| *p == from);
        let source_change = self.change.iter().all(|p| *p == from);
        if single_source && source_change {
            if from == to && self.recipients.iter().all(|p| *p == to) {
                return (Hidden, Reason::SamePool);
            }
            // Only a single payment enters the destination pool in this model.
            if self.recipients.len() == 1 {
                return if address(from) == Public {
                    (Inferable, Reason::Shielding)
                } else {
                    (Inferable, Reason::PoolTransfer)
                };
            }
        }
        (Exposure::Unknown, Reason::Complex)
    }
}

/// ZIP 2006 restricts the old Orchard pool. NU8 prohibits net Sapling inflows.
/// This summary cannot establish same-receiver change or validate pool balances.
pub fn assess_proposal(p: &Proposal) -> Option<Assessment> {
    if p.inputs.is_empty()
        || p.recipients.is_empty()
        || [p.inputs.len(), p.recipients.len(), p.change.len()]
            .iter()
            .any(|n| *n > 64)
    {
        return None;
    }
    let has_output = |pool| p.recipients.contains(&pool) || p.change.contains(&pool);
    let known = !p.inputs.iter().any(unspecified);
    let restricted = p.recipients.contains(&Orchard)
        || (known
            && [Sapling, Orchard]
                .iter()
                .any(|pool| has_output(*pool) && !p.inputs.contains(pool)));
    let sender = if p
        .inputs
        .iter()
        .any(|pool| address(*pool) == Exposure::Public)
    {
        Exposure::Public
    } else if p.inputs.contains(&Unknown) {
        Exposure::Unknown
    } else {
        Exposure::Hidden
    };
    let recipients: Vec<_> = p
        .recipients
        .iter()
        .map(|&to| {
            let (amount, reason) = p.amount(to, restricted);
            Payment {
                address: address(to),
                amount,
                reason,
            }
        })
        .collect();
    let status = if restricted {
        Status::Restricted
    } else if p
        .inputs
        .iter()
        .chain(&p.recipients)
        .chain(&p.change)
        .any(unspecified)
        || recipients.iter().any(|r| r.amount == Exposure::Unknown)
        || p.change.contains(&Orchard)
        || (has_output(Sapling) && p.inputs.iter().any(|pool| *pool != Sapling))
    {
        Status::Partial
    } else {
        Status::Modeled
    };
    Some(Assessment {
        status,
        sender,
        recipients,
        change: p.change.iter().copied().map(address).collect(),
        fee: Exposure::Public,
    })
}
