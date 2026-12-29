// Included inside commands::tests::offline_contract::quantumlens.
use super::*;
use zcash_address::{ToAddress as _, ZcashAddress};
use zcash_protocol::consensus::{BlockHeight, NetworkType, NetworkUpgrade};
use zingolib::LocalNetwork;
use zingolib::data::{proposal::total_fee, receivers::transaction_request_from_receivers};

fn ironwood_client() -> LightClient {
    let network = LocalNetwork::new(&[(NetworkUpgrade::Nu8, BlockHeight::from_u32(1))])
        .expect("all upgrades through NU8 activate at height one");
    let wallet =
        SyntheticWalletBuilder::new(zingolib::testutils::test_vectors::seeds::HOSPITAL_MUSEUM_SEED)
            .activation_heights(network)
            .ironwood_note(100_000_000)
            .build();
    RT.block_on(LightClient::new_for_test(wallet))
}

fn transparent_address() -> String {
    ZcashAddress::from_transparent_p2pkh(NetworkType::Regtest, [4; 20]).encode()
}

fn review(status: &str, recipients: json::JsonValue) -> json::JsonValue {
    json::object! {
        "model" => "mainnet-nu8",
        "scope" => "regtest-simulation",
        "status" => status,
        "sender" => "hidden",
        "recipients" => recipients,
        "change" => json::array!["hidden"],
        "fee" => "public",
    }
}

fn assert_send(client: &mut LightClient, args: &[&str], privacy: json::JsonValue) {
    // Get the original fee from an independent, unstored wallet preview.
    let receivers = crate::commands::utils::parse_send_args(args).expect("valid send arguments");
    let request = transaction_request_from_receivers(receivers).expect("valid request");
    let preview = RT
        .block_on(client.preview_send(request, zip32::AccountId::ZERO))
        .expect("wallet can fund this request");
    let fee = total_fee(&preview).expect("fee fits").into_u64();
    assert!(fee > 0);

    let output = assert_works_offline(client, "send", args);
    // Exact equality rejects extra fields, including raw addresses, amounts, memos and IDs.
    let expected = json::object! { "fee" => fee, "privacy" => privacy };
    let response = json::parse(&output).expect("send returns JSON");
    assert!(
        response == expected,
        "unexpected fields or exposure in send response"
    );
    // Only the verified synthetic response is shown by the offline demo.
    println!("Zingo send {}", response.dump());
}

#[test]
fn replacing_a_shielded_proposal_refreshes_the_review_for_a_public_payment() {
    let mut client = ironwood_client();
    let shielded = own_unified_address(&mut client);
    assert_send(
        &mut client,
        &[&shielded, "54321", "private fixture memo"],
        review(
            "modeled",
            json::array![json::object! { "address" => "hidden", "amount" => "hidden" }],
        ),
    );
    assert_send(
        &mut client,
        &[&transparent_address(), "65432"],
        review(
            "modeled",
            json::array![json::object! { "address" => "public", "amount" => "public" }],
        ),
    );
    assert_works_offline(&mut client, "decline", &[]);
}

#[test]
fn mixed_payments_keep_request_order_and_leave_the_shielded_amount_unknown() {
    let mut client = ironwood_client();
    let payments = json::array![
        json::object! { "address" => transparent_address(), "amount" => 43210 },
        json::object! { "address" => own_unified_address(&mut client), "amount" => 56789 }
    ];
    assert_send(
        &mut client,
        &[&payments.dump()],
        review(
            "partial",
            json::array![
                json::object! { "address" => "public", "amount" => "public" },
                json::object! { "address" => "hidden", "amount" => "unknown" }
            ],
        ),
    );
    assert_works_offline(&mut client, "decline", &[]);
}

#[test]
fn a_failed_send_after_decline_returns_the_wallet_error_without_a_stale_review() {
    let mut client = ironwood_client();
    let address = transparent_address();
    assert_send(
        &mut client,
        &[&address, "76543"],
        review(
            "modeled",
            json::array![json::object! { "address" => "public", "amount" => "public" }],
        ),
    );
    let declined = assert_works_offline(&mut client, "decline", &[]);
    assert!(!declined.contains("privacy"));
    let error = exec(&mut client, "send", &[&address, "200000000"])
        .expect_err("the request exceeds the only funded note");
    let message = render_error_chain(&error);
    assert!(message.contains("Insufficient balance"));
    assert!(!message.contains("privacy"));
}

#[test]
fn before_nu8_send_preserves_the_fee_and_marks_the_review_unavailable() {
    let mut client = funded_offline_client();
    let address = own_unified_address(&mut client);
    assert_send(
        &mut client,
        &[&address, "50000"],
        json::object! { "status" => "unavailable", "reason" => "inactive-upgrade" },
    );
    assert_works_offline(&mut client, "decline", &[]);
}

#[test]
fn tex_transfer_has_no_combined_privacy_verdict() {
    let mut client = ironwood_client();
    let address = zingolib::testutils::interpret_taddr_as_tex_addr([8; 20], &client.chain_type());
    assert_send(
        &mut client,
        &[&address, "50000"],
        json::object! { "status" => "unavailable", "reason" => "unsupported-plan" },
    );
    assert_works_offline(&mut client, "decline", &[]);
}

#[test]
fn failed_replacement_has_no_fresh_report_and_a_new_proposal_can_be_reviewed() {
    let mut client = ironwood_client();
    let shielded = own_unified_address(&mut client);
    let visible = transparent_address();
    assert_send(
        &mut client,
        &[&shielded, "54321"],
        review(
            "modeled",
            json::array![json::object! { "address" => "hidden", "amount" => "hidden" }],
        ),
    );
    let error = exec(&mut client, "send", &[&visible, "200000000"])
        .expect_err("the replacement cannot be funded");
    assert!(!render_error_chain(&error).contains("privacy"));
    // An unsuccessful replacement does not settle the earlier pending plan.
    assert_works_offline(&mut client, "decline", &[]);
    assert_send(
        &mut client,
        &[&visible, "76543"],
        review(
            "modeled",
            json::array![json::object! { "address" => "public", "amount" => "public" }],
        ),
    );
    assert_works_offline(&mut client, "decline", &[]);
}
