//! Synthetic proposals only. No wallet, keys, signing or transmission.
use super::*;
use std::collections::BTreeMap;
use zcash_address::{ToAddress as _, ZcashAddress};
use zcash_client_backend::{
    data_api::wallet::{ConfirmationsPolicy, TargetHeight},
    fees::{ChangeValue, TransactionBalance},
    wallet::WalletTransparentOutput,
};
use zcash_primitives::transaction::fees::zip317;
use zcash_protocol::{
    consensus::{BlockHeight, NetworkType},
    value::Zatoshis,
    PoolType,
};
use zcash_transparent::{
    address::TransparentAddress,
    bundle::{OutPoint, TxOut},
};

const HEIGHT: u32 = 3_685_000;
const CHANGE: Zatoshis = Zatoshis::const_from_u64(10_000);

fn payments() -> JsonValue {
    let address = ZcashAddress::from_transparent_p2pkh(NetworkType::Main, [8; 20]);
    json::array![object! { "address" => address.encode(), "amount" => 50_000 }]
}

fn plan(input_index: u32, target: u32, change: ChangeValue) -> ProportionalFeeProposal {
    let script = TransparentAddress::PublicKeyHash([7; 20]).script();
    let input = WalletTransparentOutput::from_parts(
        OutPoint::new([1; 32], input_index),
        TxOut::new(Zatoshis::const_from_u64(100_000), script.into()),
        None,
        None,
        None,
        None,
    )
    .expect("synthetic input");
    ProportionalFeeProposal::single_step(
        payment_request(&payments()).expect("valid synthetic request"),
        BTreeMap::from([(0, PoolType::TRANSPARENT)]),
        vec![input],
        None,
        BlockHeight::from_u32(target - 1),
        TransactionBalance::new(vec![change], Zatoshis::const_from_u64(40_000))
            .expect("synthetic balance"),
        zip317::FeeRule::standard(),
        TargetHeight::from(target),
        ConfirmationsPolicy::default(),
        false,
        true,
    )
    .expect("balanced proposal")
}

fn preview() -> (Review, JsonValue) {
    Review::capture(
        ChainType::Mainnet,
        payments(),
        plan(0, HEIGHT, ChangeValue::ironwood(CHANGE, None)),
    )
    .expect("preview")
}

fn envelope(mut answer: JsonValue) -> JsonValue {
    answer["kind"] = "quantumlens-reviewed".into();
    answer["payments"] = payments();
    answer
}

#[test]
fn preview_only_releases_fee_report_and_opaque_id_and_accepts_the_same_request_once() {
    let (review, answer) = preview();
    assert_eq!(answer.len(), 3);
    assert_eq!(answer["fee"].as_u64(), Some(40_000));
    assert_eq!(answer["privacy"]["status"], "modeled");
    let id = answer["reviewId"].as_str().expect("opaque id");
    assert!(id.len() == 32 && id.bytes().all(|c| c.is_ascii_hexdigit()));
    let mut slot = Some(review);
    let raw = envelope(answer).dump();
    let (review, request) = consume(&mut slot, ChainType::Mainnet, &raw).expect("same review");
    assert!(request == payment_request(&payments()).unwrap());
    assert!(review.matches(&plan(0, HEIGHT, ChangeValue::ironwood(CHANGE, None))));
    assert!(consume(&mut slot, ChainType::Mainnet, &raw).is_none());
}

#[test]
fn even_identical_privacy_and_fee_cannot_substitute_an_input_or_new_anchor() {
    let (review, answer) = preview();
    for different in [
        plan(1, HEIGHT, ChangeValue::ironwood(CHANGE, None)),
        plan(0, HEIGHT + 1, ChangeValue::ironwood(CHANGE, None)),
    ] {
        assert!(quantumlens::review(ChainType::Mainnet, &different) == answer["privacy"]);
        assert_eq!(total_fee(&different).unwrap().into_u64(), 40_000);
        assert!(!review.matches(&different));
    }
}

#[test]
fn any_envelope_drift_or_parse_failure_consumes_the_review() {
    for field in [
        "reviewId",
        "privacy",
        "fee",
        "payments",
        "kind",
        "unexpected",
    ] {
        let (review, answer) = preview();
        let mut changed = envelope(answer);
        match field {
            "privacy" => changed["privacy"]["sender"] = "hidden".into(),
            "payments" => changed["payments"][0]["amount"] = 49_999.into(),
            "fee" => changed["fee"] = 40_001.into(),
            _ => changed[field] = "wrong".into(),
        }
        let mut slot = Some(review);
        assert!(consume(&mut slot, ChainType::Mainnet, &changed.dump()).is_none());
        assert!(slot.is_none());
    }
    for malformed in ["", "[]", "{}", "null", r#"{"kind":"quantumlens-reviewed"}"#] {
        let mut slot = Some(preview().0);
        assert!(consume(&mut slot, ChainType::Mainnet, malformed).is_none());
        assert!(slot.is_none());
    }
}

#[test]
fn a_stale_discard_cannot_remove_a_new_review_and_expiry_fails_closed() {
    let (old, _) = preview();
    let (new, answer) = preview();
    let id = new.id.clone();
    let mut slot = Some(new);
    assert!(!discard(&mut slot, &old.id));
    assert!(discard(&mut slot, &id));
    assert!(consume(&mut slot, ChainType::Mainnet, &envelope(answer).dump()).is_none());
    let (mut expired, answer) = preview();
    expired.expires = Instant::now();
    assert!(consume(
        &mut Some(expired),
        ChainType::Mainnet,
        &envelope(answer).dump()
    )
    .is_none());
}

#[test]
fn restricted_is_refused_and_unavailable_still_requires_exact_review() {
    for (change, status, allowed) in [
        (ChangeValue::sapling(CHANGE, None), "restricted", false),
        (
            ChangeValue::ephemeral_transparent(CHANGE),
            "unavailable",
            true,
        ),
    ] {
        let (review, answer) =
            Review::capture(ChainType::Mainnet, payments(), plan(0, HEIGHT, change)).unwrap();
        assert_eq!(answer["privacy"]["status"], status);
        let raw = envelope(answer).dump();
        assert_eq!(
            consume(&mut Some(review), ChainType::Mainnet, &raw).is_some(),
            allowed
        );
    }
    let (review, answer) = preview();
    assert!(consume(
        &mut Some(review),
        ChainType::Testnet,
        &envelope(answer).dump()
    )
    .is_none());
}

#[test]
fn malformed_rows_cannot_silently_drop_a_memo_or_turn_into_empty_payments() {
    assert!(payment_request(&json::array![]).is_none());
    assert!(payment_request(&object! {}).is_none());
    let mut rows = payments();
    rows[0]["memo"] = false.into();
    assert!(payment_request(&rows).is_none());
}

// This case uses the real Zingo proposal builder, with no indexer or signer.
// Stop at the last comparison before the existing confirmation routine.
#[cfg(feature = "quantumlens-fixtures")]
#[test]
fn funded_offline_wallet_rechecks_the_exact_preview_before_confirmation() {
    use zcash_protocol::consensus::NetworkUpgrade;
    use zingolib::{testutils::synthetic_wallet::SyntheticWalletBuilder, LocalNetwork};

    let network = LocalNetwork::new(&[(NetworkUpgrade::Nu8, BlockHeight::from_u32(1))]).unwrap();
    let wallet =
        SyntheticWalletBuilder::new(zingolib::testutils::test_vectors::seeds::HOSPITAL_MUSEUM_SEED)
            .activation_heights(network)
            .ironwood_note(100_000_000)
            .build();
    crate::RT.block_on(async {
        let mut client = LightClient::new_for_test(wallet).await;
        let address = ZcashAddress::from_transparent_p2pkh(NetworkType::Regtest, [4; 20]).encode();
        let rows = json::array![object! { "address" => address.as_str(), "amount" => 25_000_000 }];
        let ask = |kind: &str| object! { "kind" => kind, "payments" => rows.clone() };
        let report =
            json::parse(&super::preview(&client, ask("quantumlens-preview")).await).unwrap();
        let fee = json::parse(&super::preview(&client, ask("quantumlens-quote")).await).unwrap();
        assert_eq!(report.len(), 3);
        assert!(fee.len() == 1 && fee["fee"].as_u64().unwrap() > 0 && report["fee"] == fee["fee"]);
        let expected = object! {
            "model" => "mainnet-nu8", "scope" => "regtest-simulation", "status" => "modeled",
            "sender" => "hidden", "fee" => "public", "change" => json::array!["hidden"],
            "recipients" => json::array![object! { "address" => "public", "amount" => "public" }]
        };
        assert!(report["privacy"] == expected);
        println!(
            "Offline wallet fixture {}",
            object! {"privacy" => expected, "fee" => fee["fee"].clone()}.dump()
        );
        let mut confirm = report;
        confirm["kind"] = "quantumlens-reviewed".into();
        confirm["payments"] = rows.clone();
        let request = confirm.dump();
        assert!(prepare_reviewed(&mut client, &request).await);
        client.clear_proposal().await;
        assert!(!prepare_reviewed(&mut client, &request).await);
        let fresh =
            json::parse(&super::preview(&client, ask("quantumlens-preview")).await).unwrap();
        confirm["reviewId"] = fresh["reviewId"].clone();
        confirm["payments"][0]["amount"] = 25_000_001.into();
        assert!(!prepare_reviewed(&mut client, &confirm.dump()).await);
    });
}
