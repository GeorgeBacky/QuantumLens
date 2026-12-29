//! Compiled only into the isolated Windows Hello regtest addon.
//! The normal native send and confirm functions own review and transmission.
use crate::{
    keep_network_status, spawn_promise, with_lightclient_write, with_panic_guard, ZingolibError, RT,
};
use json::object;
use neon::prelude::*;
use pepper_sync::wallet::{traits::SyncTransactions, IronwoodNote, NoteInterface, SyncMode};
use std::{num::NonZeroU32, sync::Mutex, time::Duration};
use tokio::time::{sleep, timeout};
use zcash_keys::{address::UnifiedAddress, encoding::AddressCodec};
use zcash_protocol::{
    consensus::{BlockHeight, BranchId, NetworkUpgrade},
    memo::Memo,
    TxId,
};
use zingolib::{
    config::{ChainType, ClientConfig, WalletConfig},
    lightclient::LightClient,
    testutils::{
        default_test_wallet_settings, tempfile,
        test_vectors::seeds::{ABANDON_ART_SEED, HOSPITAL_MUSEUM_SEED},
    },
    utils::conversion::txid_from_hex_encoded_str,
    wallet::{keys::unified::ReceiverSelection, LightWallet},
    LocalNetwork,
};
use zip32::AccountId;

const INDEXER: &str = "http://127.0.0.1:19167";
const START: u32 = 110;
const MINED: u32 = START + 1;
const AMOUNT: u64 = 25_000_000;
const FEE: u64 = 2_000;
const LIMIT: Duration = Duration::from_secs(120);
const CHAIN: ChainType = match LocalNetwork::new(&[(NetworkUpgrade::Nu8, BlockHeight::from_u32(1))])
{
    Ok(network) => ChainType::Regtest(network),
    Err(_) => panic!("invalid NU8 activation"),
};

// Keep the directory alive between calls. A receipt consumes the session, even
// on failure. No caller supplies a wallet path, key, network or destination.
enum Session {
    New,
    Open(tempfile::TempDir),
    Closed,
}
static SESSION: Mutex<Session> = Mutex::new(Session::New);
type Result<T> = std::result::Result<T, ZingolibError>;

fn failure(stage: &str) -> ZingolibError {
    ZingolibError::Init(format!("Hello regtest: {stage}"))
}

fn require(enabled: bool, stage: &str) -> Result<()> {
    enabled.then_some(()).ok_or_else(|| failure(stage))
}

fn opted_in() -> Result<()> {
    require(
        std::env::var("QUANTUMLENS_REGTEST_HELLO").as_deref() == Ok("1"),
        "disabled",
    )
}

fn wallet_config(vector: &str) -> WalletConfig {
    WalletConfig::MnemonicPhrase {
        mnemonic_phrase: vector.to_owned(),
        no_of_accounts: NonZeroU32::MIN,
        birthday: 1,
        wallet_settings: default_test_wallet_settings(),
    }
}

// As in the mined recommendation test, the UA contains the very same
// transparent receiver as the first preview, plus the shielded receivers.
fn addresses() -> Result<String> {
    let mut wallet = LightWallet::new(CHAIN, wallet_config(HOSPITAL_MUSEUM_SEED))
        .map_err(|_| failure("recipient"))?;
    let (_, shielded) = wallet
        .generate_unified_address(ReceiverSelection::all_shielded(), AccountId::ZERO)
        .map_err(|_| failure("shielded receiver"))?;
    let (_, legacy) = wallet
        .generate_transparent_address(AccountId::ZERO, false)
        .map_err(|_| failure("transparent receiver"))?;
    let unified = UnifiedAddress::from_receivers(
        shielded.orchard().copied(),
        shielded.sapling().copied(),
        Some(legacy),
        None,
        None,
    )
    .ok_or_else(|| failure("unified address"))?;
    Ok(object! {
        "transparent" => legacy.encode(&CHAIN),
        "unified" => unified.encode(&CHAIN)
    }
    .dump())
}

async fn tip(client: &mut LightClient) -> Result<u64> {
    let uri = http::Uri::from_static(INDEXER);
    require(
        client.chain_type() == CHAIN && client.indexer_uri().as_ref() == Some(&uri),
        "wrong client",
    )?;
    let info = client.info().await.map_err(|_| failure("server info"))?;
    require(
        info.server_uri == uri
            && info.chain_name == "regtest"
            && info.sapling_activation_height == 1
            && info.consensus_branch_id == "42e13092",
        "wrong indexer",
    )?;
    Ok(info.latest_block_height)
}

async fn fresh(dir: &tempfile::TempDir, vector: &str, height: u32) -> Result<LightClient> {
    let config = ClientConfig::builder()
        .set_chain_type(CHAIN)
        .set_wallet_dir(dir.path().to_path_buf())
        .set_wallet_config(wallet_config(vector))
        .set_indexer_uri(http::Uri::from_static(INDEXER))
        .send_over_nakednet()
        .build()
        .map_err(|_| failure("configuration"))?;
    let mut client = LightClient::new(config, false)
        .await
        .map_err(|_| failure("fresh wallet"))?;
    require(
        tip(&mut client).await? == u64::from(height),
        "unexpected tip",
    )?;
    let sync = client
        .sync_to_tip_and_await()
        .await
        .map_err(|_| failure("initial scan"))?;
    require(
        sync.sync_end_height == BlockHeight::from_u32(height)
            && sync.blocks_scanned == height
            && (height != START || sync.ironwood_outputs_scanned == START)
            && client.sync_mode() == SyncMode::NotRunning
            && tip(&mut client).await? == u64::from(height),
        "incomplete scan",
    )?;
    Ok(client)
}

fn start() -> Result<String> {
    opted_in()?;
    let mut state = SESSION.lock().map_err(|_| failure("session"))?;
    require(matches!(*state, Session::New), "already started")?;
    *state = Session::Closed;
    let dir = tempfile::tempdir().map_err(|_| failure("sender directory"))?;
    let result = addresses()?;
    let client = RT.block_on(async {
        timeout(LIMIT, fresh(&dir, ABANDON_ART_SEED, START))
            .await
            .map_err(|_| failure("sender timeout"))?
    })?;
    with_lightclient_write(|slot| -> Result<()> {
        require(slot.is_none(), "wallet already open")?;
        keep_network_status(Some(client.network_status()));
        *slot = Some(client);
        Ok(())
    })?;
    *state = Session::Open(dir);
    Ok(result)
}

async fn check_sender(mut sender: LightClient, txid: TxId) -> Result<u64> {
    loop {
        let height = tip(&mut sender).await?;
        if height == u64::from(MINED) {
            break;
        }
        require(height == u64::from(START), "unexpected mined height")?;
        sleep(Duration::from_millis(250)).await;
    }
    let sync = sender
        .sync_to_tip_and_await()
        .await
        .map_err(|_| failure("sender rescan"))?;
    let block = BlockHeight::from_u32(MINED);
    require(sync.sync_end_height == block, "sender tip")?;
    sender.go_offline().await;
    let wallet = sender.wallet().read().await;
    let record = wallet
        .get_wallet_transactions()
        .map_err(|_| failure("sender history"))?
        .get(&txid)
        .ok_or_else(|| failure("missing transaction"))?;
    let tx = record.transaction();
    let fee = wallet
        .calculate_transaction_fee(record)
        .map_err(|_| failure("fee"))?
        .into_u64();
    require(
        record.status().get_confirmed_height() == Some(block)
            && tx.txid() == txid
            && tx.consensus_branch_id() == BranchId::for_height(&CHAIN, block)
            && tx.ironwood_bundle().is_some()
            && tx.transparent_bundle().is_none()
            && fee == FEE,
        "sender mismatch",
    )?;
    Ok(fee)
}

async fn check_recipient(txid: TxId) -> Result<usize> {
    let dir = tempfile::tempdir().map_err(|_| failure("recipient directory"))?;
    let mut recipient = fresh(&dir, HOSPITAL_MUSEUM_SEED, MINED).await?;
    recipient.go_offline().await;
    let wallet = recipient.wallet().read().await;
    let notes = wallet.note_summaries::<IronwoodNote>(true);
    require(
        notes.len() == 1
            && notes.iter().all(|note| {
                note.txid == txid
                    && note.status.get_confirmed_height() == Some(BlockHeight::from_u32(MINED))
                    && note.account_id == AccountId::ZERO
                    && note.value == AMOUNT
            })
            && wallet
                .wallet_outputs::<IronwoodNote>()
                .iter()
                .all(|note| matches!(note.memo(), Memo::Empty))
            && wallet.transparent_output_summaries(true).is_empty(),
        "recipient mismatch",
    )?;
    Ok(notes.len())
}

fn received(raw: &str) -> Result<String> {
    opted_in()?;
    require(raw.len() == 64, "invalid transaction ID")?;
    let txid = txid_from_hex_encoded_str(raw).map_err(|_| failure("invalid transaction ID"))?;
    let mut state = SESSION.lock().map_err(|_| failure("session"))?;
    let Session::Open(dir) = std::mem::replace(&mut *state, Session::Closed) else {
        return Err(failure("no open session"));
    };
    drop(state);
    // Take ownership before waiting for the indexer, closing the send path
    // immediately and keeping network work outside the global client lock.
    let sender = with_lightclient_write(|slot| {
        let client = slot.as_ref().ok_or_else(|| failure("sender missing"))?;
        require(
            client.wallet_path().parent() == Some(dir.path()) && client.chain_type() == CHAIN,
            "sender changed",
        )?;
        keep_network_status(None);
        slot.take().ok_or_else(|| failure("sender missing"))
    })?;
    RT.block_on(async {
        let fee = timeout(LIMIT, check_sender(sender, txid))
            .await
            .map_err(|_| failure("confirmation timeout"))??;
        let received = timeout(LIMIT, check_recipient(txid))
            .await
            .map_err(|_| failure("receipt timeout"))??;
        Ok(object! { "height" => MINED, "fee" => fee, "received" => received }.dump())
    })
}

fn hello_start(mut cx: FunctionContext) -> JsResult<JsPromise> {
    if cx.len() != 0 {
        return cx.throw_type_error("helloStart takes no arguments");
    }
    spawn_promise(&mut cx, || with_panic_guard(start))
}

fn hello_received(mut cx: FunctionContext) -> JsResult<JsPromise> {
    if cx.len() != 1 {
        return cx.throw_type_error("helloReceived requires one transaction ID");
    }
    let txid = cx.argument::<JsString>(0)?.value(&mut cx);
    spawn_promise(&mut cx, move || with_panic_guard(|| received(&txid)))
}

pub(super) fn register(cx: &mut ModuleContext) -> NeonResult<()> {
    cx.export_function("helloStart", hello_start)?;
    cx.export_function("helloReceived", hello_received)?;
    Ok(())
}
