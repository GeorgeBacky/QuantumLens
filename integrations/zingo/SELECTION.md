# Why start with Zingo CLI?

The first QuantumLens integration targets the `send` command in
[Zingo CLI at `4f38ffdb`](https://github.com/zingolabs/zingolib/tree/4f38ffdbd2fd127bb693582b0df5ca66e5b6e74c/bin/cli).
The [MIT-licensed Rust wallet](https://github.com/zingolabs/zingolib/blob/4f38ffdbd2fd127bb693582b0df5ca66e5b6e74c/bin/cli/Cargo.toml#L1-L12)
uses [`zcash_client_backend` 0.26.0](https://github.com/zingolabs/zingolib/blob/4f38ffdbd2fd127bb693582b0df5ca66e5b6e74c/Cargo.toml#L54-L62).
A [CLI update on December 25, 2026](https://github.com/zingolabs/zingolib/commit/7b55aba6c6ef8e065a961228b2c615fca121ed2e)
and [Zingo PC's use of the same wallet library](https://github.com/zingolabs/zingo-pc/blob/fd14d635e531de5ea1aebf51dde06e0f7daa2a5a/native/Cargo.toml#L302-L304)
show ongoing development and reuse. Neither establishes a CLI user count.

## What the wallet knows before signing

The upstream [`send` handler](https://github.com/zingolabs/zingolib/blob/4f38ffdbd2fd127bb693582b0df5ca66e5b6e74c/bin/cli/src/commands.rs#L621-L639)
returns the fee after Zingolib [stores a copy of the proposal](https://github.com/zingolabs/zingolib/blob/4f38ffdbd2fd127bb693582b0df5ca66e5b6e74c/crates/zingolib/src/lightclient/propose.rs#L42-L76).
The feature-gated hook can inspect the same plan before the user chooses
[`confirm` or `decline`](https://github.com/zingolabs/zingolib/blob/4f38ffdbd2fd127bb693582b0df5ca66e5b6e74c/bin/cli/src/commands.rs#L2154-L2159).
Zingolib itself [reads selected notes, payment pools and proposed change](https://github.com/zingolabs/zingolib/blob/4f38ffdbd2fd127bb693582b0df5ca66e5b6e74c/crates/zingolib/src/wallet/propose.rs#L88-L114)
from each step. This lets QuantumLens use the wallet's choice of receiver
even when an address offers several options.

## Other candidates

- **Zingo PC** supports [Windows](https://github.com/zingolabs/zingo-pc/blob/fd14d635e531de5ea1aebf51dde06e0f7daa2a5a/README.md#L1-L18).
  It [clears the fee proposal](https://github.com/zingolabs/zingo-pc/blob/fd14d635e531de5ea1aebf51dde06e0f7daa2a5a/src/components/send/useSendFlow.ts#L77-L103)
  and [proposes again after review](https://github.com/zingolabs/zingo-pc/blob/fd14d635e531de5ea1aebf51dde06e0f7daa2a5a/src/rpc/rpc.ts#L1264-L1278).
  A desktop integration would need to revalidate the final proposal and
  show changed findings before confirmation.
- **Zkool** exposes [selected inputs, recipients and change in its Rust planner](https://github.com/hhanh00/zkool2/blob/56c26ec3babcff5b9b6d7248e0baa3c7efb3fa0d/rust/src/pay/plan.rs#L362-L374).
  Its [display model](https://github.com/hhanh00/zkool2/blob/56c26ec3babcff5b9b6d7248e0baa3c7efb3fa0d/rust/src/pay/mod.rs#L401-L414)
  lacks a change flag. The assessment would need to travel from the planner
  to the [Flutter review screen](https://github.com/hhanh00/zkool2/blob/56c26ec3babcff5b9b6d7248e0baa3c7efb3fa0d/lib/pages/tx.dart#L149-L161).

Scope is limited to a local integration and an offline fixture with synthetic
data. The fixture exercises proposal review without signing or broadcasting.
