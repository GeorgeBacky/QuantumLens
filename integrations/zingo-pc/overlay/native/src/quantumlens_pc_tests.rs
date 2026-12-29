//! Disposable test wallets only. Signing requires an ignored test, explicit
//! opt-in and one of the two fixed loopback fixtures.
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

// The ordinary test suite uses only offline proposals.
#[cfg(feature = "quantumlens-fixtures")]
mod fixtures {
    use super::super::preview as native_preview;
    use super::*;
    use zcash_protocol::{
        consensus::{BranchId, NetworkUpgrade},
        TxId,
    };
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

    // Both destinations come from one disposable recipient, distinct from the
    // sender. The wallet verifies the shared transparent receiver before it can
    // compare the actual pools chosen for these two requests.
    fn recipient_options(chain: ChainType, seed: &str) -> (String, String, String, String) {
        use zcash_keys::{address::UnifiedAddress, encoding::AddressCodec};
        use zingolib::{
            config::WalletConfig,
            testutils::default_test_wallet_settings,
            wallet::{keys::unified::ReceiverSelection, LightWallet},
        };
        let mut wallet = LightWallet::new(
            chain,
            WalletConfig::MnemonicPhrase {
                mnemonic_phrase: seed.to_owned(),
                no_of_accounts: 1.try_into().unwrap(),
                birthday: 1,
                wallet_settings: default_test_wallet_settings(),
            },
        )
        .unwrap();
        let (_, shielded) = wallet
            .generate_unified_address(ReceiverSelection::all_shielded(), AccountId::ZERO)
            .unwrap();
        let (_, legacy) = wallet
            .generate_transparent_address(AccountId::ZERO, false)
            .unwrap();
        let (_, unrelated) = wallet
            .generate_transparent_address(AccountId::ZERO, false)
            .unwrap();
        assert!(legacy != unrelated);
        let combine = |receiver| {
            UnifiedAddress::from_receivers(
                shielded.orchard().copied(),
                shielded.sapling().copied(),
                Some(receiver),
                None,
                None,
            )
            .unwrap()
            .encode(&chain)
        };
        (
            legacy.encode(&chain),
            combine(legacy),
            combine(unrelated),
            shielded.encode(&chain),
        )
    }

    // The test only holds a shared client reference during selection and
    // comparison. Zingolib requires &mut LightClient to store a send proposal.
    async fn selected(
        client: &LightClient,
        rows: &JsonValue,
        tip: BlockHeight,
        destination: PoolType,
    ) -> ProportionalFeeProposal {
        let request = payment_request(rows).expect("comparison payment");
        let plan = client
            .preview_send(request, AccountId::ZERO)
            .await
            .unwrap_or_else(|_| panic!("comparison selection failed"));
        assert_eq!(BlockHeight::from(plan.min_target_height()), tip + 1);
        assert_eq!(plan.steps().len(), 1);
        let step = plan.steps().first();
        assert!(step.transaction_request() == &payment_request(rows).unwrap());
        let payment = &step.transaction_request().payments()[&0];
        assert!(payment.amount().unwrap().into_u64() == rows[0]["amount"].as_u64().unwrap());
        assert!(payment.recipient_address().encode() == rows[0]["address"].as_str().unwrap());
        assert!(payment.memo().is_none());
        assert!(step.transparent_inputs().is_empty());
        assert!(step
            .shielded_inputs()
            .unwrap()
            .notes()
            .iter()
            .all(|note| PoolType::Shielded(note.note().pool()) == PoolType::IRONWOOD));
        assert_eq!(step.payment_pools().get(&0), Some(&destination));
        let change = step.balance().proposed_change();
        assert_eq!(change.len(), 1);
        assert_eq!(change[0].output_pool(), PoolType::IRONWOOD);
        assert!(step.balance().fee_required().into_u64() > 0);
        assert_eq!(step.balance().fee_required(), total_fee(&plan).unwrap());
        plan
    }

    fn check_slot(answer: &JsonValue, selected: &ProportionalFeeProposal) {
        let current = slot();
        let review = current.as_ref().expect("active original review");
        assert!(Some(review.id.as_str()) == answer["reviewId"].as_str());
        assert!(review.payments == answer["payments"]);
        assert!(review.matches(selected));
    }

    async fn compare_same_recipient(
        client: &mut LightClient,
        tip: BlockHeight,
        recipient_seed: &str,
        mined: bool,
    ) -> JsonValue {
        use pepper_sync::wallet::SyncMode;

        assert!(!client.is_online());
        assert_eq!(client.sync_mode(), SyncMode::NotRunning);
        let chain = client.chain_type();
        let active = chain == ChainType::Regtest(nu8());
        let (legacy, unified, wrong, unlinked) = recipient_options(chain, recipient_seed);
        let rows =
            |address: &str| json::array![object! { "address" => address, "amount" => 25_000_000 }];
        let original = selected(client, &rows(&legacy), tip, PoolType::TRANSPARENT).await;
        let alternative = selected(client, &rows(&unified), tip, PoolType::IRONWOOD).await;
        let before = original.steps().first();
        let after = alternative.steps().first();
        assert!(before.shielded_inputs() == after.shielded_inputs());
        assert_eq!(before.anchor_height(), after.anchor_height());
        let fee = |plan: &ProportionalFeeProposal| total_fee(plan).unwrap().into_u64();
        let first = quantumlens::review(chain, &original);
        let second = quantumlens::review(chain, &alternative);
        if active {
            assert!(first == report("modeled", &[("public", "public")]));
            assert!(second == report("modeled", &[("hidden", "hidden")]));
        } else {
            let unavailable = object! { "status" => "unavailable", "reason" => "inactive-upgrade" };
            assert!(first == unavailable && second == unavailable);
        }

        let answer = reviewed(client, rows(&legacy), first.clone()).await;
        assert_eq!(answer["fee"].as_u64(), Some(fee(&original)));
        if mined {
            check_mined_inputs(client, tip, &[PoolType::TRANSPARENT], &[]).await;
        }
        let request = |address: &str| {
            object! {
                "kind" => "quantumlens-compare", "reviewId" => answer["reviewId"].clone(),
                "address" => address
            }
        };
        let mut stale = request(&unified);
        let mut wrong_id = answer["reviewId"].as_str().unwrap().to_owned();
        let digit = if wrong_id.starts_with('0') { "1" } else { "0" };
        wrong_id.replace_range(0..1, digit);
        stale["reviewId"] = wrong_id.into();
        let mut modified = request(&unified);
        modified["amount"] = 25_000_001.into();
        for invalid in [
            stale,
            modified,
            request(&legacy),
            request(&wrong),
            request(&unlinked),
            request(""),
        ] {
            assert!(native_preview(client, invalid).await == preview_error());
        }
        check_slot(&answer, &original);
        let reply = native_preview(client, request(&unified)).await;
        let (decision, index) = if active {
            let expected = object! {
                "decision" => "recommended", "recommendedIndex" => 1,
                "fee" => fee(&alternative), "privacy" => second.clone()
            };
            let actual = json::parse(&reply).expect("comparison reply");
            assert!(actual == expected);
            (
                actual["decision"].clone(),
                actual["recommendedIndex"].clone(),
            )
        } else {
            assert!(reply == preview_error());
            (JsonValue::from("unavailable"), JsonValue::Null)
        };
        assert_eq!(client.sync_mode(), SyncMode::NotRunning);
        check_slot(&answer, &original);
        assert!(!slot().as_ref().unwrap().matches(&alternative));

        // Even a perfectly reconstructed alternative cannot use the original
        // approval. A failed substitution must consume that approval exactly once.
        let mut substitution = answer.clone();
        substitution["payments"] = rows(&unified);
        substitution["privacy"] = second.clone();
        substitution["fee"] = fee(&alternative).into();
        assert!(!prepare_reviewed(client, &substitution.dump()).await);
        assert!(slot().is_none());
        assert!(!prepare_reviewed(client, &answer.dump()).await);
        assert!(native_preview(client, request(&unified)).await == preview_error());

        let fresh = reviewed(client, rows(&unified), second.clone()).await;
        assert!(fresh["reviewId"] != answer["reviewId"]);
        assert_eq!(fresh["fee"].as_u64(), Some(fee(&alternative)));
        if mined {
            check_mined_inputs(client, tip, &[PoolType::IRONWOOD], &[]).await;
        }
        assert!(native_preview(client, request(&unified)).await == preview_error());
        check_slot(&fresh, &alternative);
        check_once(client, fresh).await;
        assert!(slot().is_none());

        // Do not emit requests, review handles or the wallet's selected inputs.
        let summary = |plan: &ProportionalFeeProposal, report: &JsonValue| {
            object! {
                "fee" => fee(plan), "sender" => report["sender"].clone(),
                "recipient" => report["recipients"][0]["address"].clone(),
                "amount" => report["recipients"][0]["amount"].clone()
            }
        };
        object! {
            "case" => "same-recipient", "network" => if active { "NU8" } else { "NU6.3" },
            "height" => u32::from(tip),
            "decision" => decision, "recommendedIndex" => index,
            "original" => summary(&original, &first), "alternative" => summary(&alternative, &second)
        }
    }

    #[test]
    fn funded_offline_compares_same_recipient_without_reusing_or_signing_a_review() {
        scenario(async {
            let mut client = funded(&[100_000_000]).await;
            compare_same_recipient(
                &mut client,
                BlockHeight::from_u32(20),
                zingolib::testutils::test_vectors::seeds::ABANDON_ART_SEED,
                false,
            )
            .await;
        });
    }

    #[test]
    fn funded_offline_comparisons_reject_changed_inputs_expiry_and_cancellation() {
        scenario(async {
            let client = funded(&[100_000_000]).await;
            let changed = funded(&[99_999_999]).await;
            let (legacy, unified, _, _) = recipient_options(
                client.chain_type(),
                zingolib::testutils::test_vectors::seeds::ABANDON_ART_SEED,
            );
            let rows =
                json::array![object! { "address" => legacy.as_str(), "amount" => 25_000_000 }];
            let expected = report("modeled", &[("public", "public")]);
            let original = reviewed(&client, rows.clone(), expected.clone()).await;
            let mut request = object! {
                "kind" => "quantumlens-compare", "reviewId" => original["reviewId"].clone(),
                "address" => unified
            };
            // Same network, target and fee, but a different note balance.
            assert!(native_preview(&changed, request.clone()).await == preview_error());
            assert!(native_preview(&client, request.clone()).await != preview_error());
            slot().as_mut().unwrap().expires = Instant::now();
            assert!(native_preview(&client, request.clone()).await == preview_error());
            let fresh = reviewed(&client, rows, expected).await;
            assert!(native_preview(&client, request.clone()).await == preview_error());
            request["reviewId"] = fresh["reviewId"].clone();
            let discard = object! {
                "kind" => "quantumlens-discard", "reviewId" => fresh["reviewId"].clone()
            };
            assert_eq!(
                native_preview(&client, discard).await,
                r#"{"discarded":true}"#
            );
            assert!(native_preview(&client, request).await == preview_error());
            assert!(slot().is_none());
        });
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
    async fn check_mined_inputs(
        client: &LightClient,
        tip: BlockHeight,
        destinations: &[PoolType],
        confirmed_sends: &[TxId],
    ) {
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
            // After a real send the selector may use our confirmed change.
            assert!(is_coinbase(record.transaction()) || confirmed_sends.contains(note.txid()));
            let height = record
                .status()
                .get_confirmed_height()
                .expect("confirmed input");
            assert!(height > BlockHeight::from_u32(0) && height <= tip);
        }
        assert!(step.payment_pools().values().eq(destinations));
        let change = step.balance().proposed_change();
        assert_eq!(change.len(), 1);
        assert_eq!(change[0].output_pool(), PoolType::IRONWOOD);
    }

    // Test harness protocol. The runner matches this disposable txid against
    // Zebra's sole mempool entry before mining it. Do not retain the raw pipe.
    async fn sign_and_confirm(
        client: &mut LightClient,
        uri: &http::Uri,
        tip: BlockHeight,
        case: &str,
        fee: u64,
        privacy: Option<&JsonValue>,
    ) -> TxId {
        use pepper_sync::wallet::{traits::SyncTransactions, SyncMode};
        use std::io::Write;

        assert_eq!(client.sync_mode(), SyncMode::NotRunning);
        assert!(matches!(client.chain_type(), ChainType::Regtest(_)));
        assert!(client.indexer_uri().as_ref() == Some(uri));
        let next = tip + 1;
        let branch = BranchId::for_height(&client.chain_type(), next);
        let branch_id = format!("{:08x}", u32::from(branch));
        let checked_tip = |info: zingolib::data::ServerInfo| {
            assert_eq!(info.server_uri, *uri);
            assert_eq!(info.chain_name, "regtest");
            assert_eq!(info.sapling_activation_height, 1);
            assert_eq!(info.consensus_branch_id, branch_id);
            BlockHeight::from_u32(info.latest_block_height.try_into().unwrap())
        };
        assert_eq!(checked_tip(client.info().await.unwrap()), tip);

        // The same stored-proposal confirmation as the native PC endpoint.
        // No fallback or automatic retry when the result is uncertain.
        let sent = client
            .send_stored_proposal(true)
            .await
            .unwrap_or_else(|_| panic!("regtest {case} signing or submission failed"));
        assert_eq!(sent.len(), 1);
        let txid = sent[0];
        let mut result = object! {
            "branch" => branch_id.as_str(), "txid" => txid.to_string(), "height" => u32::from(next)
        };
        println!("\nSubmitted regtest {}", result.dump());
        std::io::stdout().flush().unwrap();

        tokio::time::timeout(Duration::from_secs(120), async {
            loop {
                let indexed = checked_tip(client.info().await.unwrap());
                if indexed == next {
                    break;
                }
                assert_eq!(indexed, tip, "unexpected block while waiting for miner");
                tokio::time::sleep(Duration::from_millis(250)).await;
            }
            let synced = client
                .sync_to_tip_and_await()
                .await
                .expect("regtest resync");
            assert_eq!(synced.sync_end_height, next);
        })
        .await
        .expect("regtest confirmation timed out");

        let wallet = client.wallet().read().await;
        let record = wallet
            .get_wallet_transactions()
            .unwrap()
            .get(&txid)
            .expect("submitted transaction");
        assert_eq!(record.status().get_confirmed_height(), Some(next));
        let tx = record.transaction();
        assert!(tx.txid() == txid);
        assert_eq!(tx.consensus_branch_id(), branch);
        assert_eq!(
            wallet.calculate_transaction_fee(record).unwrap().into_u64(),
            fee
        );
        let ironwood = tx.ironwood_bundle().expect("Ironwood bundle");
        let transparent = tx.transparent_bundle();
        let shield = case == "shield";
        assert_eq!(
            transparent.map_or(0, |bundle| bundle.input_count()),
            usize::from(shield)
        );
        assert_eq!(
            transparent.map_or(0, |bundle| bundle.output_count()),
            usize::from(matches!(case, "transparent" | "mixed"))
        );
        if shield {
            assert_eq!(i64::from(ironwood.value_balance()), fee as i64 - 25_000_000);
        }
        result["case"] = case.into();
        result["fee"] = fee.into();
        if let Some(report) = privacy {
            result["privacy"] = report.clone();
        }
        println!("Signed regtest {}", result.dump());
        txid
    }

    async fn overlap_quotes(
        client: &LightClient,
        proposal: &zingolib::data::proposal::ProportionalFeeShieldProposal,
    ) {
        use std::{
            future::{poll_fn, Future},
            pin::pin,
            task::Poll,
        };

        // Hold the real wallet lock until all three calls are in flight. A
        // join alone could let each quote finish before the next even starts.
        let rows = json::array![transparent()];
        let gate = client.wallet().write().await;
        let mut first = pin!(client.preview_shield(AccountId::ZERO));
        let mut second = pin!(client.preview_shield(AccountId::ZERO));
        let mut send = pin!(query(client, "quantumlens-quote", &rows));
        poll_fn(|cx| {
            assert!(first.as_mut().poll(cx).is_pending());
            assert!(second.as_mut().poll(cx).is_pending());
            assert!(send.as_mut().poll(cx).is_pending());
            Poll::Ready(())
        })
        .await;
        drop(gate);
        let (first, second, quote) = tokio::time::timeout(Duration::from_secs(30), async {
            tokio::join!(first, second, send)
        })
        .await
        .expect("overlapping wallet quotes timed out");
        for preview in [first.unwrap(), second.unwrap()] {
            assert!(preview.steps() == proposal.steps());
            assert_eq!(preview.min_target_height(), proposal.min_target_height());
        }

        // A send preview and cancellation must also preserve the pending shield.
        let preview = query(client, "quantumlens-preview", &rows).await;
        assert!(quote["fee"].is_number() && quote["fee"] == preview["fee"]);
        let cancel = object! {
            "kind" => "quantumlens-discard", "reviewId" => preview["reviewId"].clone()
        };
        assert_eq!(
            native_preview(client, cancel).await,
            r#"{"discarded":true}"#
        );
        let fresh = client.preview_shield(AccountId::ZERO).await.unwrap();
        assert!(fresh.steps() == proposal.steps());
        assert_eq!(fresh.min_target_height(), proposal.min_target_height());
    }

    #[test]
    fn funded_offline_overlapping_quotes_match_the_pending_shield() {
        scenario(async {
            let wallet = SyntheticWalletBuilder::new(HOSPITAL_MUSEUM_SEED)
                .activation_heights(nu8())
                .ironwood_note(100_000_000)
                .transparent_output(25_000_000)
                .build();
            let mut client = LightClient::new_for_test(wallet).await;
            let shield = client.propose_shield(AccountId::ZERO).await.unwrap();
            overlap_quotes(&client, &shield).await;
            client.clear_proposal().await;
        });
    }

    async fn shield_confirmed_payment(
        client: &mut LightClient,
        uri: &http::Uri,
        tip: BlockHeight,
        funding: TxId,
    ) {
        assert!(crate::refuse_while_deposit_resumes(client).await.is_none());
        let proposal = client.propose_shield(AccountId::ZERO).await.unwrap();
        assert_eq!(BlockHeight::from(proposal.min_target_height()), tip + 1);
        assert_eq!(proposal.steps().len(), 1);
        let step = proposal.steps().first();
        assert!(step.is_shielding());
        assert_eq!(step.transparent_inputs().len(), 1);
        let source = step.transparent_inputs()[0].outpoint();
        assert!(source.hash() == funding.as_ref() && source.n() == 0);
        let fee = step.balance().fee_required().into_u64();
        assert_eq!(step.balance().proposed_change().len(), 1);
        assert_eq!(
            step.balance().proposed_change()[0].value().into_u64() + fee,
            25_000_000
        );

        overlap_quotes(client, &proposal).await;
        // Confirm the original shield without proposing a second time.
        sign_and_confirm(client, uri, tip, "shield", fee, None).await;
    }

    async fn check_received_payments(
        recipient: &mut LightClient,
        uri: &http::Uri,
        height: u32,
        expected: &[(TxId, u32, u64)],
        memo: Option<&str>,
    ) -> usize {
        use pepper_sync::wallet::{IronwoodNote, NoteInterface};
        use zcash_protocol::memo::Memo;

        let info = recipient
            .info()
            .await
            .expect("recipient regtest server info");
        assert_eq!(info.server_uri, *uri);
        assert_eq!(info.chain_name, "regtest");
        assert_eq!(info.sapling_activation_height, 1);
        assert_eq!(info.latest_block_height, u64::from(height));
        let tip = BlockHeight::from_u32(height);
        let branch = u32::from(BranchId::for_height(&recipient.chain_type(), tip));
        assert_eq!(info.consensus_branch_id, format!("{branch:08x}"));
        let synced =
            tokio::time::timeout(Duration::from_secs(120), recipient.sync_to_tip_and_await())
                .await
                .expect("recipient sync timed out")
                .expect("recipient regtest sync");
        assert_eq!(synced.sync_end_height, tip);
        assert_eq!(synced.blocks_scanned, height);
        recipient.go_offline().await;

        let wallet = recipient.wallet().read().await;
        if memo.is_none() {
            // The summary omits binary memos too. Inspect the decrypted notes.
            assert!(wallet
                .wallet_outputs::<IronwoodNote>()
                .iter()
                .all(|note| matches!(note.memo(), Memo::Empty)));
            assert!(wallet.transparent_output_summaries(true).is_empty());
        }
        let notes = wallet.note_summaries::<IronwoodNote>(true);
        assert_eq!(notes.len(), expected.len());
        for &(txid, height, amount) in expected {
            let note = notes
                .iter()
                .find(|note| note.txid == txid)
                .expect("received payment");
            assert_eq!(
                note.status.get_confirmed_height(),
                Some(BlockHeight::from_u32(height))
            );
            assert_eq!(note.account_id, AccountId::ZERO);
            assert!(note.value == amount && note.memo.as_deref() == memo);
        }
        notes.len()
    }

    async fn run_recommendations(
        client: &mut LightClient,
        uri: &http::Uri,
        mut tip: BlockHeight,
        recipient_config: zingolib::config::ClientConfig,
    ) {
        const FEE: u64 = 2_000;
        let chain = client.chain_type();
        let active = chain == ChainType::Regtest(nu8());
        let branch = u32::from(BranchId::for_height(&chain, tip));
        let mut verified = object! { "branch" => format!("{branch:08x}") };
        let (legacy, unified, _, _) = recipient_options(chain, HOSPITAL_MUSEUM_SEED);
        let mut confirmed = Vec::new();

        for amount in [25_000_000_u64, 5_000_000] {
            assert!(slot().is_none());
            let rows = |address: &str| {
                json::array![object! {
                    "address" => address, "amount" => amount
                }]
            };
            let original = selected(client, &rows(&legacy), tip, PoolType::TRANSPARENT).await;
            let alternative = selected(client, &rows(&unified), tip, PoolType::IRONWOOD).await;
            let before = original.steps().first();
            let after = alternative.steps().first();
            assert!(before.shielded_inputs() == after.shielded_inputs());
            assert_eq!(before.anchor_height(), after.anchor_height());
            let public = if active {
                report("modeled", &[("public", "public")])
            } else {
                object! { "status" => "unavailable", "reason" => "inactive-upgrade" }
            };
            let old = reviewed(client, rows(&legacy), public.clone()).await;
            check_mined_inputs(client, tip, &[PoolType::TRANSPARENT], &confirmed).await;
            check_slot(&old, &original);
            let request = object! {
                "kind" => "quantumlens-compare", "reviewId" => old["reviewId"].clone(),
                "address" => unified.as_str()
            };
            let reply = native_preview(client, request.clone()).await;
            check_slot(&old, &original);
            assert!(!slot().as_ref().unwrap().matches(&alternative));

            if !active {
                assert!(quantumlens::review(chain, &alternative) == public);
                assert!(reply == preview_error());
                let cancel = object! {
                    "kind" => "quantumlens-discard", "reviewId" => old["reviewId"].clone()
                };
                assert_eq!(
                    native_preview(client, cancel).await,
                    r#"{"discarded":true}"#
                );
                assert!(slot().is_none());
                assert!(!prepare_reviewed(client, &old.dump()).await);
                verified["decision"] = "unavailable".into();
                verified["recommendedIndex"] = JsonValue::Null;
                break;
            }

            let hidden = report("modeled", &[("hidden", "hidden")]);
            assert!(quantumlens::review(chain, &alternative) == hidden);
            assert_eq!(total_fee(&alternative).unwrap().into_u64(), FEE);
            let comparison = json::parse(&reply).expect("live comparison");
            assert!(
                comparison
                    == object! {
                        "decision" => "recommended", "recommendedIndex" => 1,
                        "fee" => FEE, "privacy" => hidden.clone()
                    }
            );
            verified["decision"] = comparison["decision"].clone();
            verified["recommendedIndex"] = comparison["recommendedIndex"].clone();

            // Even the exact recommended edit cannot reuse the first approval.
            let mut substitution = old.clone();
            substitution["payments"] = rows(&unified);
            substitution["fee"] = comparison["fee"].clone();
            substitution["privacy"] = comparison["privacy"].clone();
            assert!(!prepare_reviewed(client, &substitution.dump()).await);
            assert!(slot().is_none());
            assert!(!prepare_reviewed(client, &old.dump()).await);

            // Independently review the complete UA and amount. Check the full
            // native plan before prepare_reviewed reselects it one last time.
            let fresh = reviewed(client, rows(&unified), hidden).await;
            assert!(fresh["reviewId"] != old["reviewId"]);
            assert!(fresh["payments"] == rows(&unified));
            assert!(fresh["fee"] == comparison["fee"]);
            assert!(fresh["privacy"] == comparison["privacy"]);
            assert!(native_preview(client, request).await == preview_error());
            check_mined_inputs(client, tip, &[PoolType::IRONWOOD], &confirmed).await;
            check_slot(&fresh, &alternative);
            let raw = fresh.dump();
            assert!(prepare_reviewed(client, &raw).await);
            assert!(slot().is_none());
            let txid = sign_and_confirm(
                client,
                uri,
                tip,
                "recommended",
                FEE,
                Some(&fresh["privacy"]),
            )
            .await;
            assert!(!prepare_reviewed(client, &raw).await);
            assert!(!confirmed.contains(&txid));
            confirmed.push(txid);
            tip = tip + 1;
        }
        client.go_offline().await;
        let expected = if active {
            assert_eq!(confirmed.len(), 2);
            vec![
                (confirmed[0], 111, 25_000_000),
                (confirmed[1], 112, 5_000_000),
            ]
        } else {
            assert!(confirmed.is_empty());
            Vec::new()
        };
        let mut recipient = LightClient::new(recipient_config, false)
            .await
            .expect("fresh recommendation recipient");
        let received =
            check_received_payments(&mut recipient, uri, tip.into(), &expected, None).await;
        verified["received"] = received.into();
        println!("\nRecommendation verified {}", verified.dump());
    }

    #[derive(PartialEq)]
    enum Regtest {
        Preview,
        Signed,
        Recommended,
    }

    // Opt-in only. Use a fresh wallet on a dedicated regtest chain
    // mining to Zingolib's REG_O_ADDR_FROM_ABANDONART test vector. This path
    // never calls SyntheticWalletBuilder or injects notes or checkpoints.
    async fn mined_regtest(port_var: &str, network: LocalNetwork, mode: Regtest) {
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
        let sign = mode != Regtest::Preview;
        if mode == Regtest::Recommended {
            assert!(
                std::env::var("QUANTUMLENS_REGTEST_RECOMMEND").as_deref() == Ok("1"),
                "requires explicit disposable regtest recommendation opt-in"
            );
        }
        if sign {
            assert!(
                std::env::var("QUANTUMLENS_REGTEST_SIGN").as_deref() == Ok("1"),
                "requires explicit disposable regtest signing opt-in"
            );
            assert_eq!(port.get(), if network == nu8() { 19167 } else { 19067 });
        }
        let uri: http::Uri = format!("http://127.0.0.1:{port}").parse().unwrap();
        let chain = ChainType::Regtest(network);
        let temp = tempfile::tempdir().unwrap();
        let wallet_config = |seed: &str| WalletConfig::MnemonicPhrase {
            mnemonic_phrase: seed.to_owned(),
            no_of_accounts: 1.try_into().unwrap(),
            birthday: 1,
            wallet_settings: default_test_wallet_settings(),
        };
        let client_config = |directory: &std::path::Path, seed: &str| {
            ClientConfig::builder()
                .set_chain_type(chain)
                .set_wallet_dir(directory.to_path_buf())
                .set_wallet_config(wallet_config(seed))
                .set_indexer_uri(uri.clone())
                .send_over_nakednet()
                .build()
                .unwrap()
        };
        let mut client = LightClient::new(client_config(temp.path(), ABANDON_ART_SEED), false)
            .await
            .expect("loopback client");
        let info = client.info().await.expect("regtest server info");
        assert_eq!(info.server_uri, uri);
        assert_eq!(info.chain_name, "regtest");
        assert_eq!(info.sapling_activation_height, 1);
        let mut tip = BlockHeight::from_u32(info.latest_block_height.try_into().unwrap());
        let branch = u32::from(BranchId::for_height(&chain, tip));
        assert_eq!(info.consensus_branch_id, format!("{branch:08x}"));
        if sign {
            assert_eq!(info.latest_block_height, 110);
            assert_eq!(
                info.consensus_branch_id,
                if network == nu8() {
                    "42e13092"
                } else {
                    "37a5165b"
                }
            );
        }
        let synced = tokio::time::timeout(Duration::from_secs(120), client.sync_to_tip_and_await())
            .await
            .expect("loopback sync timed out")
            .expect("regtest sync");
        assert_eq!(synced.sync_end_height, tip);
        assert_eq!(synced.blocks_scanned, u32::from(tip));
        assert_eq!(synced.ironwood_outputs_scanned, synced.blocks_scanned);
        if mode == Regtest::Recommended {
            let fresh = tempfile::tempdir().unwrap();
            run_recommendations(
                &mut client,
                &uri,
                tip,
                client_config(fresh.path(), HOSPITAL_MUSEUM_SEED),
            )
            .await;
            return;
        }
        let mut public = transparent();
        if sign {
            // Keep the first public output for the subsequent legacy shield.
            public["address"] =
                zingolib::testutils::lightclient::get_base_address(&client, PoolType::TRANSPARENT)
                    .await
                    .into();
        } else {
            client.go_offline().await;
            assert!(!client.is_online());
            let result = compare_same_recipient(&mut client, tip, HOSPITAL_MUSEUM_SEED, true).await;
            println!("Comparison regtest {}", result.dump());
        }

        // A separate public test vector owns the shielded recipient.
        let (_, address) = LightWallet::new(chain, wallet_config(HOSPITAL_MUSEUM_SEED))
            .unwrap()
            .generate_unified_address(ReceiverSelection::orchard_only(), AccountId::ZERO)
            .unwrap();
        let mut private = shielded();
        private["address"] = address.encode(&chain).into();
        let mut confirmed_sends = Vec::new();
        for (case, rows, pools, modeled) in [
            (
                "transparent",
                json::array![public],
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
            check_mined_inputs(&client, tip, &pools, &confirmed_sends).await;
            if sign {
                let raw = answer.dump();
                assert!(prepare_reviewed(&mut client, &raw).await);
                assert!(slot().is_none());
                let txid = sign_and_confirm(
                    &mut client,
                    &uri,
                    tip,
                    case,
                    answer["fee"].as_u64().unwrap(),
                    Some(&answer["privacy"]),
                )
                .await;
                assert!(!prepare_reviewed(&mut client, &raw).await);
                confirmed_sends.push(txid);
                tip = tip + 1;
                continue;
            }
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
        if sign {
            shield_confirmed_payment(&mut client, &uri, tip, confirmed_sends[0]).await;
            client.go_offline().await;
            // Recover from the recipient's public test seed and chain alone.
            // No saved sender state, injected notes or preloaded checkpoints.
            let fresh = tempfile::tempdir().unwrap();
            let mut recipient =
                LightClient::new(client_config(fresh.path(), HOSPITAL_MUSEUM_SEED), false)
                    .await
                    .expect("fresh recipient client");
            check_received_payments(
                &mut recipient,
                &uri,
                114,
                &[
                    (confirmed_sends[1], 112, 5_000_000),
                    (confirmed_sends[2], 113, 5_000_000),
                ],
                Some("review fixture"),
            )
            .await;
        }
    }

    #[test]
    #[ignore = "requires a dedicated NU8 regtest indexer with mined test funds"]
    fn loopback_regtest_nu8() {
        scenario(mined_regtest(
            "QUANTUMLENS_REGTEST_NU8_PORT",
            nu8(),
            Regtest::Preview,
        ));
    }

    #[test]
    #[ignore = "requires a dedicated NU6.3 regtest indexer with mined test funds"]
    fn loopback_regtest_nu63() {
        scenario(mined_regtest(
            "QUANTUMLENS_REGTEST_NU63_PORT",
            ChainType::DEFAULT_REGTEST_NETWORK,
            Regtest::Preview,
        ));
    }

    #[test]
    #[ignore = "signs and submits disposable NU8 transactions to the loopback miner"]
    fn signed_regtest_nu8() {
        scenario(mined_regtest(
            "QUANTUMLENS_REGTEST_NU8_PORT",
            nu8(),
            Regtest::Signed,
        ));
    }

    #[test]
    #[ignore = "signs and submits disposable NU6.3 transactions to the loopback miner"]
    fn signed_regtest_nu63() {
        scenario(mined_regtest(
            "QUANTUMLENS_REGTEST_NU63_PORT",
            ChainType::DEFAULT_REGTEST_NETWORK,
            Regtest::Signed,
        ));
    }

    #[test]
    #[ignore = "compares and cancels an unavailable recommendation on the NU6.3 loopback miner"]
    fn recommended_regtest_nu63() {
        scenario(mined_regtest(
            "QUANTUMLENS_REGTEST_NU63_PORT",
            ChainType::DEFAULT_REGTEST_NETWORK,
            Regtest::Recommended,
        ));
    }

    #[test]
    #[ignore = "signs two separately reviewed recommendations on the NU8 loopback miner"]
    fn recommended_regtest_nu8() {
        scenario(mined_regtest(
            "QUANTUMLENS_REGTEST_NU8_PORT",
            nu8(),
            Regtest::Recommended,
        ));
    }
}
