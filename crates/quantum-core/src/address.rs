use serde::Serialize;
use std::convert::Infallible;
use zcash_address::{
    ConversionError, TryFromAddress, ZcashAddress,
    unified::{Address, Container, Receiver},
};
use zcash_protocol::consensus::NetworkType;

/// Only the encoding and receiver types leave the decoder. This does not
/// validate key material, determine ownership, or attest to spendability.
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AddressInfo {
    pub network: &'static str,
    pub format: &'static str,
    pub receivers: Vec<&'static str>,
    pub has_metadata: bool,
}

impl AddressInfo {
    fn new(net: NetworkType, format: &'static str, receivers: Vec<&'static str>) -> Self {
        Self {
            network: match net {
                NetworkType::Main => "mainnet",
                NetworkType::Test => "testnet",
                NetworkType::Regtest => "regtest",
            },
            format,
            receivers,
            has_metadata: false,
        }
    }
}

type Converted = Result<AddressInfo, ConversionError<Infallible>>;

impl TryFromAddress for AddressInfo {
    type Error = Infallible;

    fn try_from_unified(net: NetworkType, ua: Address) -> Converted {
        let receivers = ua
            .items()
            .iter()
            .map(|receiver| match receiver {
                Receiver::Orchard(_) => "orchard",
                Receiver::Sapling(_) => "sapling",
                Receiver::P2pkh(_) => "p2pkh",
                Receiver::P2sh(_) => "p2sh",
                Receiver::PqP2sh(_) => "pqP2sh",
                Receiver::Unknown { .. } => "unknown",
            })
            .collect();
        let mut info = Self::new(net, "unified", receivers);
        info.has_metadata = !ua.metadata_items().is_empty();
        Ok(info)
    }

    fn try_from_sapling(net: NetworkType, _: [u8; 43]) -> Converted {
        Ok(Self::new(net, "sapling", vec!["sapling"]))
    }
    fn try_from_transparent_p2pkh(net: NetworkType, _: [u8; 20]) -> Converted {
        Ok(Self::new(net, "transparent", vec!["p2pkh"]))
    }
    fn try_from_transparent_p2sh(net: NetworkType, _: [u8; 20]) -> Converted {
        Ok(Self::new(net, "transparent", vec!["p2sh"]))
    }
    fn try_from_tex(net: NetworkType, _: [u8; 20]) -> Converted {
        Ok(Self::new(net, "tex", vec!["p2pkh"]))
    }
}

pub fn inspect_address(input: &str) -> Option<AddressInfo> {
    if input.len() > 2048 || !input.is_ascii() {
        return None;
    }
    ZcashAddress::try_from_encoded(input.trim())
        .ok()?
        .convert()
        .ok()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn validates_encoding_and_checksum() {
        let address = "t1Hsc1LR8yKnbbe3twRp88p6vFfC5t7DLbs";
        let info = inspect_address(address).unwrap();
        assert_eq!(info.network, "mainnet");
        assert_eq!(info.receivers, ["p2pkh"]);
        assert!(inspect_address(&format!("{address}a")).is_none());
        assert!(!serde_json::to_string(&info).unwrap().contains(address));
    }

    #[test]
    fn rejects_non_addresses() {
        for input in ["", "not a Zcash address", "🔑", &"t".repeat(2049)] {
            assert!(inspect_address(input).is_none());
        }
    }
}
