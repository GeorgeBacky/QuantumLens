//! Read-only comparison against a live review. A matching public receiver does
//! not prove ownership of the shielded receiver. Verify the full UA separately.
use super::{
    payment_request, quantumlens, slot, total_fee, AccountId, BlockHeight, ChainType, Instant,
    LightClient, ProportionalFeeProposal, Review, TransactionRequest,
};
use json::{object, JsonValue};
use quantum_core::{
    proposal::Pool,
    recommendation::{recommend_payment, Decision},
};
use zcash_address::unified::{self, Container as _, Encoding as _};
use zcash_keys::address::{Address, UnifiedAddress};
use zcash_protocol::consensus::{NetworkUpgrade, Parameters};

fn live<'a>(current: &'a Option<Review>, chain: ChainType, id: &str) -> Option<&'a Review> {
    current.as_ref().filter(|review| {
        review.id == id && review.chain == chain && Instant::now() < review.expires
    })
}

fn requests(
    chain: ChainType,
    payments: &JsonValue,
    address: &str,
) -> Option<(TransactionRequest, TransactionRequest)> {
    if !matches!(chain, ChainType::Mainnet | ChainType::Regtest(_))
        || !(1..=2048).contains(&address.len())
        || !address.is_ascii()
        || address.trim() != address
        || payments.len() != 1
        || payments[0].has_key("memo")
    {
        return None;
    }
    let original = payment_request(payments)?;
    let payment = original.payments().get(&0)?;
    // Exclude TEX and UAs, even if they can also yield a transparent address.
    let Address::Transparent(receiver) =
        Address::try_from_zcash_address(&chain, payment.recipient_address().clone()).ok()?
    else {
        return None;
    };
    let (network, _, container) = unified::Address::decode(address).ok()?;
    if network != chain.network_type() || !container.metadata_items().is_empty() {
        return None;
    }
    let ua = UnifiedAddress::try_from(container).ok()?;
    if ua.transparent()?.legacy()? != &receiver
        || !ua.unknown().is_empty()
        || !(ua.has_orchard() || ua.has_sapling())
    {
        return None;
    }
    // Keep the entire supplied UA. Only Zingo selects the actual receiver.
    let alternative = payment_request(&json::array![object! {
        "address" => address,
        "amount" => payment.amount()?.into_u64()
    }])?;
    Some((original, alternative))
}

fn same_policy(
    chain: ChainType,
    original: &ProportionalFeeProposal,
    alternative: &ProportionalFeeProposal,
) -> bool {
    let target = BlockHeight::from(original.min_target_height());
    let before = original.fee_rule();
    let after = alternative.fee_rule();
    let anchor = original.steps().first().anchor_height();
    let other = alternative.steps().first().anchor_height();
    // A purely transparent original may have no shielded-tree lookup.
    other.is_some()
        && (anchor.is_none() || anchor == other)
        && original.min_target_height() == alternative.min_target_height()
        && original.proposed_version() == alternative.proposed_version()
        && original.confirmations_policy() == alternative.confirmations_policy()
        && before.grace_actions() == after.grace_actions()
        && before.p2pkh_standard_output_size() == after.p2pkh_standard_output_size()
        && before.legacy_input_bytes_per_action(&chain, target)
            == after.legacy_input_bytes_per_action(&chain, target)
        && before.marginal_fee(&chain, target) == after.marginal_fee(&chain, target)
}

/// Never replace or consume the review. The caller must start a fresh review
/// if the user later edits their payment to use the alternative.
pub(super) async fn compare(client: &LightClient, id: &str, address: &str) -> Option<JsonValue> {
    let chain = client.chain_type();
    let (original, alternative) = {
        let current = slot();
        let review = live(&current, chain, id)?;
        let target = BlockHeight::from(review.plan.min_target_height());
        if !chain.is_nu_active(NetworkUpgrade::Nu8, target) {
            return None;
        }
        let pair = requests(chain, &review.payments, address)?;
        if review.plan.steps().first().transaction_request() != &pair.0 {
            return None;
        }
        pair
    };

    if crate::refuse_while_deposit_resumes(client).await.is_some() {
        return None;
    }
    live(&slot(), chain, id)?;
    let fresh = client.preview_send(original, AccountId::ZERO).await.ok()?;
    if !live(&slot(), chain, id)?.matches(&fresh) {
        return None;
    }
    let before = quantumlens::summarize(&fresh).ok()?;
    if before.recipients != [Pool::Transparent] {
        return None;
    }

    let other = client
        .preview_send(alternative.clone(), AccountId::ZERO)
        .await
        .ok()?;
    live(&slot(), chain, id)?;
    if other.steps().first().transaction_request() != &alternative
        || !same_policy(chain, &fresh, &other)
    {
        return None;
    }
    let after = quantumlens::summarize(&other).ok()?;
    if !matches!(
        after.recipients.as_slice(),
        [Pool::Ironwood | Pool::Sapling]
    ) {
        return None;
    }
    let result = recommend_payment(&[before, after])?;
    let decision = match result.decision {
        Decision::Recommended => "recommended",
        Decision::Tie => "tie",
        Decision::Tradeoff => "tradeoff",
        Decision::Incomplete => "incomplete",
        Decision::Insufficient => "insufficient",
    };
    let answer = object! {
        "decision" => decision,
        "recommendedIndex" => result.recommended_index,
        "fee" => total_fee(&other).ok()?.into_u64(),
        "privacy" => quantumlens::review(chain, &other)
    };
    live(&slot(), chain, id)?;
    Some(answer)
}

#[cfg(test)]
mod tests {
    use super::*;
    use unified::{MetadataItem, Receiver, Revision, Uitem};
    use zcash_address::{ToAddress as _, ZcashAddress};
    use zcash_protocol::consensus::NetworkType::{Main, Test};

    fn row(address: ZcashAddress) -> JsonValue {
        json::array![object! { "address" => address.encode(), "amount" => 50_000 }]
    }

    fn unified(receiver: Receiver) -> unified::Address {
        // The public Orchard receiver used in the SDK adapter's proposal tests.
        let orchard = Receiver::Orchard([
            0xce, 0xcb, 0xe5, 0xe6, 0x89, 0xa4, 0x53, 0xa3, 0xfe, 0x10, 0xcc, 0xf7, 0x61, 0x7e,
            0x6c, 0x1f, 0xb3, 0x82, 0x81, 0x9d, 0x7f, 0xc9, 0x20, 0x0a, 0x1f, 0x42, 0x09, 0x2a,
            0xc8, 0x4a, 0x30, 0x37, 0x8f, 0x8c, 0x1f, 0xb9, 0x0d, 0xff, 0x71, 0xa6, 0xd5, 0x04,
            0x2d,
        ]);
        unified::Address::try_from_items(
            Revision::R0,
            vec![Uitem::Data(receiver), Uitem::Data(orchard)],
        )
        .unwrap()
    }

    #[test]
    fn preserves_the_amount_and_full_ua_for_both_legacy_receiver_types() {
        for (original, receiver) in [
            (
                ZcashAddress::from_transparent_p2pkh(Main, [4; 20]),
                Receiver::P2pkh([4; 20]),
            ),
            (
                ZcashAddress::from_transparent_p2sh(Main, [4; 20]),
                Receiver::P2sh([4; 20]),
            ),
        ] {
            let address = unified(receiver).encode(&Main);
            let (before, after) = requests(ChainType::Mainnet, &row(original), &address).unwrap();
            let recipient = &after.payments()[&0];
            assert_eq!(recipient.recipient_address().encode(), address);
            assert_eq!(recipient.amount(), before.payments()[&0].amount());
            assert!(recipient.memo().is_none());
        }
    }

    #[test]
    fn requires_a_single_ordinary_payment_to_the_exact_same_public_receiver() {
        let ua = unified(Receiver::P2pkh([4; 20]));
        let address = ua.encode(&Main);
        for recipient in [
            ZcashAddress::from_transparent_p2pkh(Main, [5; 20]),
            ZcashAddress::from_transparent_p2sh(Main, [4; 20]),
            ZcashAddress::from_transparent_p2pkh(Test, [4; 20]),
            ZcashAddress::from_tex(Main, [4; 20]),
            ZcashAddress::from_unified(Main, ua),
        ] {
            assert!(requests(ChainType::Mainnet, &row(recipient), &address).is_none());
        }
        let mut rows = row(ZcashAddress::from_transparent_p2pkh(Main, [4; 20]));
        let batch = json::array![rows[0].clone(), rows[0].clone()];
        assert!(requests(ChainType::Mainnet, &batch, &address).is_none());
        rows[0]["memo"] = "fixture".into();
        assert!(requests(ChainType::Mainnet, &rows, &address).is_none());
    }

    #[test]
    fn rejects_other_networks_metadata_and_malformed_alternatives() {
        use unified::Container as _;
        let rows = row(ZcashAddress::from_transparent_p2pkh(Main, [4; 20]));
        let ua = unified(Receiver::P2pkh([4; 20]));
        let mut items = ua.items_as_parsed().to_vec();
        items.push(Uitem::Metadata(MetadataItem::ExpiryHeight(4_000_000)));
        let expiring = unified::Address::try_from_items(Revision::R2, items).unwrap();
        for bad in [
            ua.encode(&Test),
            expiring.encode(&Main),
            rows[0]["address"].as_str().unwrap().to_string(),
            format!(" {}", ua.encode(&Main)),
            "u".repeat(2049),
            String::new(),
        ] {
            assert!(requests(ChainType::Mainnet, &rows, &bad).is_none());
        }
    }
}
