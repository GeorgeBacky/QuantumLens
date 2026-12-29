//! Test-only proposals. No user wallets, signing or transmission.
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

// These cases use Zingolib's selection and fees. Never call the signer or sender.
#[cfg(feature = "quantumlens-fixtures")]
mod fixtures {
    use super::super::preview as native_preview;
    use super::*;
    use zcash_protocol::consensus::NetworkUpgrade;
    use zingolib::{
        testutils::{
            synthetic_wallet::SyntheticWalletBuilder,
            test_vectors::{seeds::HOSPITAL_MUSEUM_SEED, REG_O_ADDR_FROM_ABANDONART},
        },
        LocalNetwork,
    };

    // The native API has one process-wide review slot. Keep a complete scenario
    // under one test lock, including the last recheck and proposal cleanup.
    fn scenario(test: impl std::future::Future<Output = ()>) {
        static SERIAL: Mutex<()> = Mutex::new(());
        let _guard = SERIAL
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner());
        forget();
        crate::RT.block_on(test);
        forget();
    }

    fn nu8() -> LocalNetwork {
        LocalNetwork::new(&[(NetworkUpgrade::Nu8, BlockHeight::from_u32(1))]).unwrap()
    }

    async fn funded(notes: &[u64]) -> LightClient {
        let wallet = notes.iter().fold(
            SyntheticWalletBuilder::new(HOSPITAL_MUSEUM_SEED).activation_heights(nu8()),
            |builder, value| builder.ironwood_note(*value),
        );
        LightClient::new_for_test(wallet.build()).await
    }

    fn transparent() -> JsonValue {
        let address = ZcashAddress::from_transparent_p2pkh(NetworkType::Regtest, [4; 20]);
        object! { "address" => address.encode(), "amount" => 25_000_000 }
    }

    fn shielded() -> JsonValue {
        object! {
            "address" => REG_O_ADDR_FROM_ABANDONART,
            "amount" => 5_000_000,
            "memo" => "review fixture"
        }
    }

    async fn query(client: &LightClient, kind: &str, rows: &JsonValue) -> JsonValue {
        let args = object! { "kind" => kind, "payments" => rows.clone() };
        json::parse(&native_preview(client, args).await).expect("native JSON response")
    }

    // The complete equality check also guards against returning payment fields,
    // memo text or input identifiers in the review or the quote.
    fn report(status: &str, recipients: &[(&str, &str)]) -> JsonValue {
        let exposures: Vec<_> = recipients
            .iter()
            .map(|(address, amount)| {
                object! { "address" => *address, "amount" => *amount }
            })
            .collect();
        object! {
            "model" => "mainnet-nu8", "scope" => "regtest-simulation", "status" => status,
            "sender" => "hidden", "fee" => "public", "change" => json::array!["hidden"],
            "recipients" => exposures
        }
    }

    async fn reviewed(client: &LightClient, rows: JsonValue, expected: JsonValue) -> JsonValue {
        let mut answer = query(client, "quantumlens-preview", &rows).await;
        assert_eq!(answer.len(), 3);
        assert!(answer["privacy"] == expected);
        let id = answer["reviewId"].as_str().expect("opaque id");
        assert!(id.len() == 32 && id.bytes().all(|c| c.is_ascii_hexdigit()));
        let fee = answer["fee"].as_u64().expect("fee");
        assert!(fee > 0);
        let quote = query(client, "quantumlens-quote", &rows).await;
        assert!(quote == object! { "fee" => fee });
        answer["kind"] = "quantumlens-reviewed".into();
        answer["payments"] = rows;
        answer
    }

    async fn check_once(client: &mut LightClient, answer: JsonValue) {
        let raw = answer.dump();
        assert!(prepare_reviewed(client, &raw).await);
        client.clear_proposal().await;
        assert!(!prepare_reviewed(client, &raw).await);
    }

    async fn public_payment(client: &LightClient) -> JsonValue {
        reviewed(
            client,
            json::array![transparent()],
            report("modeled", &[("public", "public")]),
        )
        .await
    }

    #[test]
    fn funded_offline_wallet_rechecks_the_exact_preview_before_confirmation() {
        scenario(async {
            let mut client = funded(&[100_000_000]).await;
            let answer = public_payment(&client).await;
            println!(
                "Offline wallet fixture {}",
                object! {
                    "privacy" => answer["privacy"].clone(), "fee" => answer["fee"].clone()
                }
                .dump()
            );
            check_once(&mut client, answer).await;

            let mut edited = public_payment(&client).await;
            edited["payments"][0]["amount"] = 25_000_001.into();
            assert!(!prepare_reviewed(&mut client, &edited.dump()).await);
            assert!(slot().is_none());
        });
    }

    #[test]
    fn funded_offline_shielded_payment_retains_memo_and_refuses_edits() {
        scenario(async {
            let mut client = funded(&[100_000_000]).await;
            let rows = json::array![shielded()];
            let expected = report("modeled", &[("hidden", "hidden")]);
            let answer = reviewed(&client, rows.clone(), expected.clone()).await;
            {
                let current = slot();
                let step = current.as_ref().unwrap().plan.steps().first();
                assert_eq!(step.payment_pools().get(&0), Some(&PoolType::IRONWOOD));
                let payment = &step.transaction_request().payments()[&0];
                assert!(payment
                    .memo()
                    .is_some_and(|memo| memo.as_slice() == b"review fixture"));
            }
            check_once(&mut client, answer).await;
            let original = reviewed(&client, rows, expected).await;
            let mut edit = original.clone();
            edit["payments"][0]["memo"] = "changed fixture".into();
            assert!(!prepare_reviewed(&mut client, &edit.dump()).await);
            assert!(!prepare_reviewed(&mut client, &original.dump()).await);
        });
    }

    #[test]
    fn funded_offline_mixed_recipients_report_partial_in_payment_order() {
        scenario(async {
            // Neither note covers both payments. Require selection of both.
            let mut client = funded(&[20_000_000, 20_000_000]).await;
            let rows = json::array![shielded(), transparent()];
            let expected = report("partial", &[("hidden", "unknown"), ("public", "public")]);
            let answer = reviewed(&client, rows.clone(), expected.clone()).await;
            {
                let current = slot();
                let step = current.as_ref().unwrap().plan.steps().first();
                let notes = step.shielded_inputs().unwrap().notes();
                assert_eq!(notes.len(), 2);
                assert!(notes
                    .iter()
                    .all(|n| PoolType::Shielded(n.note().pool()) == PoolType::IRONWOOD));
                assert_eq!(step.payment_pools().get(&0), Some(&PoolType::IRONWOOD));
                assert_eq!(step.payment_pools().get(&1), Some(&PoolType::TRANSPARENT));
                let change = step.balance().proposed_change();
                assert_eq!(change.len(), 1);
                assert_eq!(change[0].output_pool(), PoolType::IRONWOOD);
                assert_eq!(
                    change[0].value().into_u64() + answer["fee"].as_u64().unwrap(),
                    10_000_000
                );
            }
            check_once(&mut client, answer).await;
            let mut edit = reviewed(&client, rows, expected).await;
            edit["payments"] = json::array![transparent(), shielded()];
            assert!(!prepare_reviewed(&mut client, &edit.dump()).await);
        });
    }

    #[test]
    fn funded_offline_cancel_and_replacement_are_bound_to_the_review_id() {
        scenario(async {
            let mut client = funded(&[100_000_000]).await;
            let cancel = |answer: &JsonValue| {
                object! {
                    "kind" => "quantumlens-discard", "reviewId" => answer["reviewId"].clone()
                }
            };
            let old = public_payment(&client).await;
            let new = public_payment(&client).await;
            assert!(old["reviewId"] != new["reviewId"]);
            assert_eq!(
                native_preview(&client, cancel(&old)).await,
                r#"{"discarded":false}"#
            );
            check_once(&mut client, new).await;

            let answer = public_payment(&client).await;
            assert_eq!(
                native_preview(&client, cancel(&answer)).await,
                r#"{"discarded":true}"#
            );
            assert!(!prepare_reviewed(&mut client, &answer.dump()).await);

            let replaced = public_payment(&client).await;
            forget(); // Session replacement hook in the PC wallet guard.
            assert!(!prepare_reviewed(&mut client, &replaced.dump()).await);
        });
    }

    #[test]
    fn funded_offline_insufficient_balance_retires_the_previous_review() {
        scenario(async {
            let mut client = funded(&[100_000_000]).await;
            let old = public_payment(&client).await;
            let mut rows = json::array![transparent()];
            // The payment alone fits but leaves no room for a fee.
            rows[0]["amount"] = 100_000_000.into();
            let failed = query(&client, "quantumlens-preview", &rows).await;
            assert!(failed == object! { "error" => "quantumlens-preview-failed" });
            assert!(slot().is_none());
            assert!(!prepare_reviewed(&mut client, &old.dump()).await);
        });
    }

    #[test]
    fn funded_offline_before_nu8_only_returns_an_unavailable_assessment() {
        scenario(async {
            let wallet = SyntheticWalletBuilder::new(HOSPITAL_MUSEUM_SEED)
                .ironwood_note(100_000_000)
                .build();
            let mut client = LightClient::new_for_test(wallet).await;
            let expected = object! { "status" => "unavailable", "reason" => "inactive-upgrade" };
            let answer = reviewed(&client, json::array![transparent()], expected).await;
            check_once(&mut client, answer).await;
        });
    }

    #[test]
    fn funded_offline_reselection_rejects_change_and_fee_drift() {
        scenario(async {
            let client = funded(&[100_000_000]).await;
            // Alternative balances of the same synthetic account at the same
            // height. Keep the original request, fee and report untouched.
            for (notes, fee_changed) in [
                (vec![99_999_999], false),
                (vec![10_000_000, 10_000_000, 10_000_000], true),
            ] {
                let answer = public_payment(&client).await;
                let mut changed = funded(&notes).await;
                let request = payment_request(&answer["payments"]).unwrap();
                let fresh = changed
                    .preview_send(request, AccountId::ZERO)
                    .await
                    .unwrap();
                let fee = total_fee(&fresh).unwrap().into_u64();
                assert_eq!(fee != answer["fee"].as_u64().unwrap(), fee_changed);
                assert!(quantumlens::review(changed.chain_type(), &fresh) == answer["privacy"]);
                {
                    let current = slot();
                    let previous = &current.as_ref().unwrap().plan;
                    let change = |plan: &ProportionalFeeProposal| {
                        plan.steps().first().balance().proposed_change()[0].value()
                    };
                    assert_ne!(change(previous), change(&fresh));
                    assert_eq!(previous.min_target_height(), fresh.min_target_height());
                }
                assert!(!prepare_reviewed(&mut changed, &answer.dump()).await);
                assert!(slot().is_none());
            }
        });
    }

    // Both chains activate Ironwood at NU6.3. Only NU8 permits a modeled report.
    async fn check_mined_inputs(client: &LightClient, tip: BlockHeight, destinations: &[PoolType]) {
        use pepper_sync::wallet::traits::SyncTransactions;
        use zcash_primitives::transaction::coinbase::is_coinbase;

        let wallet = client.wallet().read().await;
        let transactions = wallet.get_wallet_transactions().unwrap();
        let current = slot();
        let plan = &current.as_ref().unwrap().plan;
        assert_eq!(BlockHeight::from(plan.min_target_height()), tip + 1);
        assert_eq!(plan.steps().len(), 1);
        let step = plan.steps().first();
        assert!(step.transparent_inputs().is_empty());
        let notes = step.shielded_inputs().unwrap().notes();
        for note in notes {
            assert_eq!(PoolType::Shielded(note.note().pool()), PoolType::IRONWOOD);
            // Zingo omits mined_height on the proposal's ReceivedNote.
            // Verify its origin against the actual scanned transaction.
            let record = transactions.get(note.txid()).expect("scanned input");
            assert!(is_coinbase(record.transaction()));
            let height = record
                .status()
                .get_confirmed_height()
                .expect("confirmed reward");
            assert!(height > BlockHeight::from_u32(0) && height <= tip);
        }
        assert!(step.payment_pools().values().eq(destinations));
        let change = step.balance().proposed_change();
        assert_eq!(change.len(), 1);
        assert_eq!(change[0].output_pool(), PoolType::IRONWOOD);
    }

    // Opt-in only. Use a fresh wallet on a dedicated, stationary regtest chain
    // mining to Zingolib's REG_O_ADDR_FROM_ABANDONART test vector. This path
    // never calls SyntheticWalletBuilder or injects notes or checkpoints.
    async fn mined_regtest(port_var: &str, network: LocalNetwork) {
        use zcash_protocol::consensus::BranchId;
        use zingolib::{
            config::{ClientConfig, WalletConfig},
            testutils::{
                default_test_wallet_settings, tempfile, test_vectors::seeds::ABANDON_ART_SEED,
            },
            wallet::{keys::unified::ReceiverSelection, LightWallet},
        };

        // A numeric port is the only configurable part of the destination.
        let port = std::env::var(port_var)
            .expect("set the regtest indexer port")
            .parse::<std::num::NonZeroU16>()
            .expect("invalid indexer port");
        let uri: http::Uri = format!("http://127.0.0.1:{port}").parse().unwrap();
        let chain = ChainType::Regtest(network);
        let temp = tempfile::tempdir().unwrap();
        let wallet_config = |seed: &str| WalletConfig::MnemonicPhrase {
            mnemonic_phrase: seed.to_owned(),
            no_of_accounts: 1.try_into().unwrap(),
            birthday: 1,
            wallet_settings: default_test_wallet_settings(),
        };
        let config = ClientConfig::builder()
            .set_chain_type(chain)
            .set_wallet_dir(temp.path().to_path_buf())
            .set_wallet_config(wallet_config(ABANDON_ART_SEED))
            .set_indexer_uri(uri.clone())
            .send_over_nakednet()
            .build()
            .unwrap();
        let mut client = LightClient::new(config, false)
            .await
            .expect("loopback client");
        let info = client.info().await.expect("regtest server info");
        assert_eq!(info.server_uri, uri);
        assert_eq!(info.chain_name, "regtest");
        assert_eq!(info.sapling_activation_height, 1);
        let tip = BlockHeight::from_u32(info.latest_block_height.try_into().unwrap());
        let branch = u32::from(BranchId::for_height(&chain, tip));
        assert_eq!(info.consensus_branch_id, format!("{branch:08x}"));
        let synced = tokio::time::timeout(Duration::from_secs(120), client.sync_to_tip_and_await())
            .await
            .expect("loopback sync timed out")
            .expect("regtest sync");
        assert_eq!(synced.sync_end_height, tip);
        assert_eq!(synced.blocks_scanned, u32::from(tip));
        assert_eq!(synced.ironwood_outputs_scanned, synced.blocks_scanned);
        client.go_offline().await;
        assert!(!client.is_online());

        // A separate public test vector owns the shielded recipient.
        let (_, address) = LightWallet::new(chain, wallet_config(HOSPITAL_MUSEUM_SEED))
            .unwrap()
            .generate_unified_address(ReceiverSelection::orchard_only(), AccountId::ZERO)
            .unwrap();
        let mut private = shielded();
        private["address"] = address.encode(&chain).into();
        for (case, rows, pools, modeled) in [
            (
                "transparent",
                json::array![transparent()],
                vec![PoolType::TRANSPARENT],
                report("modeled", &[("public", "public")]),
            ),
            (
                "shielded",
                json::array![private.clone()],
                vec![PoolType::IRONWOOD],
                report("modeled", &[("hidden", "hidden")]),
            ),
            (
                "mixed",
                json::array![private.clone(), transparent()],
                vec![PoolType::IRONWOOD, PoolType::TRANSPARENT],
                report("partial", &[("hidden", "unknown"), ("public", "public")]),
            ),
        ] {
            let expected = if network == nu8() {
                modeled
            } else {
                object! { "status" => "unavailable", "reason" => "inactive-upgrade" }
            };
            let answer = reviewed(&client, rows.clone(), expected.clone()).await;
            check_mined_inputs(&client, tip, &pools).await;
            let result = object! {
                "case" => case, "branch" => info.consensus_branch_id.as_str(), "height" => info.latest_block_height,
                "blocksScanned" => synced.blocks_scanned,
                "privacy" => answer["privacy"].clone(), "fee" => answer["fee"].clone()
            };
            check_once(&mut client, answer).await;
            if rows[0].has_key("memo") {
                let mut edited = reviewed(&client, rows, expected).await;
                edited["payments"][0]["memo"] = "changed fixture".into();
                assert!(!prepare_reviewed(&mut client, &edited.dump()).await);
                assert!(slot().is_none());
            }
            println!("Loopback regtest {}", result.dump());
        }
    }

    #[test]
    #[ignore = "requires a dedicated NU8 regtest indexer with mined test funds"]
    fn loopback_regtest_nu8() {
        scenario(mined_regtest("QUANTUMLENS_REGTEST_NU8_PORT", nu8()));
    }

    #[test]
    #[ignore = "requires a dedicated NU6.3 regtest indexer with mined test funds"]
    fn loopback_regtest_nu63() {
        scenario(mined_regtest(
            "QUANTUMLENS_REGTEST_NU63_PORT",
            ChainType::DEFAULT_REGTEST_NETWORK,
        ));
    }
}
