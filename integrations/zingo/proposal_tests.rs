use super::*;
use std::collections::BTreeMap;
use zcash_address::{
    ToAddress as _, ZcashAddress,
    unified::{Address, Encoding as _, Receiver, Revision, Uitem},
};
use zcash_client_backend::zip321::{Payment, TransactionRequest};
use zcash_client_backend::{
    data_api::wallet::{ConfirmationsPolicy, TargetHeight},
    fees::{ChangeValue, TransactionBalance},
    wallet::WalletTransparentOutput,
};
use zcash_primitives::transaction::fees::zip317;
use zcash_protocol::{
    PoolType,
    consensus::{BlockHeight, NetworkType},
    value::Zatoshis,
};
use zcash_transparent::{
    address::TransparentAddress,
    bundle::{OutPoint, TxOut},
};
use zingolib::{config::ChainType, data::proposal::ProportionalFeeProposal};

const MAINNET_NU8: u32 = 3_685_000;
const CHANGE: Zatoshis = Zatoshis::const_from_u64(10_000);

fn synthetic_input(index: u32) -> WalletTransparentOutput<()> {
    let script = TransparentAddress::PublicKeyHash([7; 20]).script();
    WalletTransparentOutput::from_parts(
        OutPoint::new([1; 32], index),
        TxOut::new(Zatoshis::const_from_u64(100_000), script.into()),
        None,
        None,
        None,
        None,
    )
    .expect("synthetic transparent input")
}

fn synthetic_send(target: u32, inputs: u32, change: ChangeValue) -> ProportionalFeeProposal {
    // First Orchard receiver in zcash_address 0.15.1's public unified address test vectors.
    // Only the wallet's selected pool distinguishes an Ironwood payment to this receiver.
    let orchard = Receiver::Orchard([
        0xce, 0xcb, 0xe5, 0xe6, 0x89, 0xa4, 0x53, 0xa3, 0xfe, 0x10, 0xcc, 0xf7, 0x61, 0x7e, 0x6c,
        0x1f, 0xb3, 0x82, 0x81, 0x9d, 0x7f, 0xc9, 0x20, 0x0a, 0x1f, 0x42, 0x09, 0x2a, 0xc8, 0x4a,
        0x30, 0x37, 0x8f, 0x8c, 0x1f, 0xb9, 0x0d, 0xff, 0x71, 0xa6, 0xd5, 0x04, 0x2d,
    ]);
    let ua = Address::try_from_items(Revision::R0, vec![Uitem::Data(orchard)])
        .expect("synthetic unified receiver");
    let shielded = Payment::without_memo(
        ZcashAddress::from_unified(NetworkType::Main, ua),
        Zatoshis::const_from_u64(100_000 * u64::from(inputs) - 70_000),
    );
    let public = Payment::without_memo(
        ZcashAddress::from_transparent_p2pkh(NetworkType::Main, [8; 20]),
        Zatoshis::const_from_u64(20_000),
    );
    // Insert in reverse order. ZIP 321 payment indices can have gaps and need not start at zero.
    let request = TransactionRequest::from_indexed(BTreeMap::from([(9, public), (2, shielded)]))
        .expect("sparse payment request");
    ProportionalFeeProposal::single_step(
        request,
        BTreeMap::from([(9, PoolType::TRANSPARENT), (2, PoolType::IRONWOOD)]),
        (0..inputs).map(synthetic_input).collect(),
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
    .expect("balanced single-step send")
}

fn unavailable(reason: &str) -> json::JsonValue {
    json::object! { "status" => "unavailable", "reason" => reason }
}

#[test]
fn mainnet_binds_reviews_to_sparse_payment_indices_and_separates_change() {
    let expected = json::object! {
        "model" => "mainnet-nu8",
        "scope" => "mainnet",
        "status" => "partial",
        "sender" => "public",
        "recipients" => json::array![
            json::object! { "address" => "hidden", "amount" => "unknown" },
            json::object! { "address" => "public", "amount" => "public" }
        ],
        "change" => json::array!["hidden"],
        "fee" => "public",
    };
    for count in [1, 64] {
        let plan = synthetic_send(MAINNET_NU8, count, ChangeValue::ironwood(CHANGE, None));
        // Check the whole response without dumping an unexpected payload on failure.
        assert!(review(ChainType::Mainnet, &plan) == expected);
    }
}

#[test]
fn network_and_target_height_gate_the_mainnet_model() {
    let plan = synthetic_send(4_726_000, 1, ChangeValue::ironwood(CHANGE, None));
    assert!(review(ChainType::Testnet, &plan) == unavailable("unsupported-network"));
    let early = synthetic_send(MAINNET_NU8 - 1, 1, ChangeValue::ironwood(CHANGE, None));
    assert!(review(ChainType::Mainnet, &early) == unavailable("inactive-upgrade"));
}

#[test]
fn oversized_input_sets_and_ephemeral_change_are_never_summarized_as_plain_sends() {
    let oversized = synthetic_send(MAINNET_NU8, 65, ChangeValue::ironwood(CHANGE, None));
    assert!(review(ChainType::Mainnet, &oversized) == unavailable("size-limit"));
    let ephemeral = synthetic_send(MAINNET_NU8, 1, ChangeValue::ephemeral_transparent(CHANGE));
    assert!(review(ChainType::Mainnet, &ephemeral) == unavailable("unsupported-plan"));
}
