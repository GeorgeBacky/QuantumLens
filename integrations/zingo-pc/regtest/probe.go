// Read-only gRPC probe pinned to the two isolated local fixtures.
package main

import (
	"bytes"
	"context"
	"encoding/hex"
	"encoding/json"
	"fmt"
	pb "github.com/zcash/lightwalletd/walletrpc"
	"google.golang.org/grpc"
	"google.golang.org/grpc/credentials/insecure"
	"io"
	"os"
	"slices"
	"time"
)

func check(err error) {
	if err != nil {
		panic(err)
	}
}
func require(ok bool, msg string) {
	if !ok {
		panic(msg)
	}
}
func main() {
	port := os.Args[1]
	branch := map[string]string{"19067": "37a5165b", "19167": "42e13092"}[port]
	require(branch != "", "unknown fixture")
	ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
	defer cancel()
	conn, err := grpc.NewClient("passthrough:///127.0.0.1:"+port, grpc.WithTransportCredentials(insecure.NewCredentials()), grpc.WithNoProxy())
	check(err)
	defer conn.Close()
	c := pb.NewCompactTxStreamerClient(conn)
	info, err := c.GetLightdInfo(ctx, &pb.Empty{})
	check(err)
	require(info.ChainName == "regtest" && info.ConsensusBranchId == branch && info.SaplingActivationHeight == 1, "unexpected network")
	tip, err := c.GetLatestBlock(ctx, &pb.ChainSpec{})
	check(err)
	require(tip.Height > 0, "empty chain")
	r, err := c.GetBlockRange(ctx, &pb.BlockRange{Start: &pb.BlockID{Height: 1}, End: &pb.BlockID{Height: tip.Height}, PoolTypes: []pb.PoolType{pb.PoolType_IRONWOOD}})
	check(err)
	prev, err := hex.DecodeString("029f11d80ef9765602235e1bc9727e3eb6ba20839319f761fee920d63401e327")
	check(err)
	slices.Reverse(prev)
	var count uint64
	for {
		b, err := r.Recv()
		if err == io.EOF {
			break
		}
		check(err)
		count++
		require(count == b.Height && bytes.Equal(prev, b.PrevHash), "broken block sequence")
		require(len(b.Vtx) == 1 && b.Vtx[0].Index == 0 && len(b.Vtx[0].IronwoodActions) == 1, "expected one Ironwood action in coinbase")
		require(uint64(b.GetChainMetadata().GetIronwoodCommitmentTreeSize()) == count, "unexpected tree size")
		prev = b.Hash
	}
	require(count == tip.Height && bytes.Equal(prev, tip.Hash), "tip mismatch")
	slices.Reverse(prev)
	tree, err := c.GetTreeState(ctx, &pb.BlockID{Height: tip.Height})
	check(err)
	require(tree.Height == tip.Height && tree.IronwoodTree != "", "unexpected tree")
	report := map[string]any{
		"grpc_endpoint": "http://127.0.0.1:" + port,
		"chain":         info.ChainName, "branch_id": info.ConsensusBranchId,
		"consensus_tip_height": info.BlockHeight, "indexed_height": tip.Height,
		"verified_contiguous_blocks": count, "ironwood_actions": count,
		"tip_hash": hex.EncodeToString(prev), "ironwood_tree_bytes": len(tree.IronwoodTree) / 2,
		"sapling_activation_height": info.SaplingActivationHeight, "node_build": info.ZcashdBuild,
		"pq_compact_support": info.PqCompactSupport, "pq_transparent_support": info.PqTransparentSupport,
		"lightwallet_protocol": info.LightwalletProtocolVersion,
	}
	d, err := json.Marshal(report)
	check(err)
	fmt.Println(string(d))
}
