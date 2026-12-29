"""Start, verify or stop two dedicated Zingo regtest networks on Linux."""
import argparse
import concurrent.futures
import datetime
import hashlib
import http.client
import json
import os
from pathlib import Path
import re
import select
import signal
import socket
import struct
import subprocess
import sys
import tempfile
import time

REGTEST_GENESIS = "029f11d80ef9765602235e1bc9727e3eb6ba20839319f761fee920d63401e327"
BRANCHES = {19032: "37a5165b", 19132: "42e13092"}

FIXTURES = {"NU6_3": 19032, "NU8": 19132}
PROGRAMS = {"l": "home/go/bin/lightwalletd", "z": "zebrad"}
# Public receiver REG_O_ADDR_FROM_ABANDONART from pinned Zingolib test vectors.
RECEIVER = "uregtest1zkuzfv5m3yhv2j4fmvq5rjurkxenxyq8r7h4daun2zkznrjaa8ra8asgdm8wwgwjvlwwrxx7347r8w0ee6dqyw4rufw4wg9djwcr6frzkezmdw6dud3wsm99eany5r8wgsctlxquu009nzd6hsme2tcsk0v3sgjvxa70er7h27z5epr67p5q767s2z5gt88paru56mxpm6pwz0cu35m"


def rpc(port, method, params=()):
    if port not in BRANCHES or method not in {
        "getblocktemplate", "getblockchaininfo", "getblock", "getpeerinfo",
        "submitblock", "getrawmempool", "getblockhash",
    }:
        raise ValueError("Unexpected RPC or address")
    client = http.client.HTTPConnection("127.0.0.1", port, timeout=30)
    body = json.dumps({"jsonrpc": "2.0", "id": 1, "method": method, "params": params})
    try:
        client.request("POST", "/", body, {"Content-Type": "application/json"})
        reply = json.load(client.getresponse())
    finally:
        client.close()
    if reply.get("error"):
        raise ValueError(reply["error"])
    return reply["result"]


def checked(port, pending=None):
    info = rpc(port, "getblockchaininfo")
    if (rpc(port, "getblockhash", [0]) != REGTEST_GENESIS or
            rpc(port, "getpeerinfo") or rpc(port, "getrawmempool") != ([] if pending is None else [pending]) or
            info["consensus"]["nextblock"] != BRANCHES[port]):
        raise ValueError("Unexpected chain, peer count or mempool")
    return info


def block(template, extra=b""):
    # Zebra supplies the coinbase, Merkle root and block commitment. Regtest
    # accepts a zero nonce and a null 36-byte solution. Only the signing
    # fixture may include one additional, explicitly matched transaction.
    def reverse(key):
        return bytes.fromhex(key)[::-1]

    return b"".join([
        struct.pack("<I", template["version"]),
        reverse(template["previousblockhash"]),
        reverse(template["defaultroots"]["merkleroot"]),
        reverse(template["blockcommitmentshash"]),
        struct.pack("<I", template["curtime"]),
        reverse(template["bits"]),
        bytes(32), bytes([36]), bytes(36), bytes([2 if extra else 1]),
        bytes.fromhex(template["coinbasetxn"]["data"]), extra,
    ])


def mine(port, count):
    start = checked(port)["blocks"]
    for height in range(start+1, start+count+1):
        for _ in range(1200):
            template = rpc(port, "getblocktemplate")
            if template["height"] == height:
                break
            time.sleep(.05)
        if template["transactions"] or template["height"] != height:
            raise ValueError("Expected the next height and coinbase only")
        if rpc(port, "submitblock", [block(template).hex()]) is not None:
            raise ValueError("Block rejected")
        if height == 1 or height % 10 == 0:
            print(f"{port}: accepted coinbase-only block {height}", flush=True)
    if checked(port)["blocks"] != start+count:
        raise ValueError("Tip failed to advance as expected")


def include(request):
    """Mine one exact Windows submission. Never mine arbitrary pending work."""
    port = next(p for p, branch in BRANCHES.items() if branch == request["branch"])
    height, txid = request["height"], request["txid"]
    if (type(height) is not int or not 111 <= height <= 114 or
            not re.fullmatch(r"[a-f0-9]{64}", txid)):
        raise ValueError("Invalid signing receipt")
    endpoints(next(name for name, p in FIXTURES.items() if p == port), port)
    for _ in range(300):
        if rpc(port, "getrawmempool"):
            break
        time.sleep(.1)
    if checked(port, txid)["blocks"] != height - 1:
        raise ValueError("Unexpected tip before inclusion")
    for _ in range(300):
        template = rpc(port, "getblocktemplate")
        if template["height"] == height and template["transactions"]:
            break
        time.sleep(.1)
    if (template["height"] != height or
            [t["hash"] for t in template["transactions"]] != [txid]):
        raise ValueError("Expected the submitted transaction alone")
    tx = template["transactions"][0]
    data = block(template, bytes.fromhex(tx["data"]))
    if rpc(port, "submitblock", [data.hex()]) is not None:
        raise ValueError("Signed transaction block rejected")
    for _ in range(300):
        if not rpc(port, "getrawmempool") and rpc(port, "getblockchaininfo")["blocks"] == height:
            break
        time.sleep(.1)
    info = checked(port)
    mined = rpc(port, "getblock", [str(height), 1])
    if (info["blocks"] != height or info["bestblockhash"] != mined["hash"] or
            mined["tx"][1:] != [txid]):
        raise ValueError("Signed transaction not recorded at the expected height")
    return {"branch": BRANCHES[port], "height": height, "fee": tx["fee"]}


def check_recommended_block(port, height, txid):
    """Check Zebra's decoded transaction independently of the wallet report."""
    transactions = rpc(port, "getblock", [str(height), 2])["tx"]
    if len(transactions) != 2:
        raise ValueError("Unexpected recommended block contents")
    payment = transactions[1]
    ironwood = payment["ironwood"]
    if (payment["txid"] != txid or payment["in_active_chain"] is not True or
            any(payment[field] != [] for field in (
                "vin", "vout", "vjoinsplit", "vShieldedSpend", "vShieldedOutput")) or
            payment["orchard"]["actions"] != [] or len(ironwood["actions"]) != 2 or
            ironwood["valueBalanceZat"] != 2000):
        raise ValueError("Unexpected pools or fee in mined recommendation")


def signed_tips(expected, *, recommended=False, hello=False):
    """Verify every block, with separate fixed counts for the two signing tests."""
    if hello and not recommended:
        raise ValueError("Device verification requires a recommended payment")
    counts = {"37a5165b": 0, "42e13092": 1 if hello else 2} if recommended else dict.fromkeys(BRANCHES.values(), 4)
    if not isinstance(expected, dict) or expected.keys() != counts.keys():
        raise ValueError("Unexpected signing branches")
    tips = {}
    for name, port in FIXTURES.items():
        endpoints(name, port)
        branch = BRANCHES[port]
        txids = expected[branch]
        count = counts[branch]
        if (not isinstance(txids, list) or len(txids) != count or
                any(not isinstance(t, str) or not re.fullmatch(r"[a-f0-9]{64}", t) for t in txids)
                or len(set(txids)) != count):
            raise ValueError("Unexpected signed transaction list")
        target = 110 + count
        before = checked(port)
        if before["blocks"] != target:
            raise ValueError("Unexpected confirmation height")
        for height in range(1, target + 1):
            mined = rpc(port, "getblock", [str(height), 1])
            if not mined["tx"] or mined["tx"][1:] != ([] if height <= 110 else [txids[height-111]]):
                raise ValueError("Unexpected signed transaction history")
            if recommended and height > 110:
                check_recommended_block(port, height, txids[height-111])
        after = checked(port)
        if after["blocks"] != target or after["bestblockhash"] != before["bestblockhash"]:
            raise ValueError("Unexpected tip change")
        tips[branch] = {"tip": target, "confirmed": count, "peers": 0, "pending": 0}
    return tips


def boot(directory, role, args):
    with (directory / f"{role}.log").open("wb") as log:
        proc = subprocess.Popen(
            ["./" + PROGRAMS[role], *args], stdout=log, stderr=subprocess.STDOUT,
            stdin=subprocess.DEVNULL, start_new_session=True,
        )
    (directory / f"{role}.pid").write_text(str(proc.pid))
    return proc


def wait_ready(proc, test):
    for _ in range(600):
        if proc.poll() is not None:
            raise RuntimeError(f"{proc.args[0]} exited with code {proc.returncode}")
        try:
            if test():
                return
        except (ConnectionError, ValueError, subprocess.CalledProcessError):
            pass
        time.sleep(.2)
    raise TimeoutError(f"{proc.args[0]} took too long")


def start(fixture, port, count):
    directory = Path(fixture)
    directory.mkdir(exist_ok=True)
    config = directory / "zebra.toml"
    config.write_text(f'''[network]
network = "Regtest"
listen_addr = "127.0.0.1:{port+1}"
initial_testnet_peers = []
initial_mainnet_peers = []
cache_dir = false
[network.testnet_parameters.activation_heights]
"{fixture.replace("_", ".")}" = 1
[mining]
miner_address = "{RECEIVER}"
[state]
ephemeral = true
[rpc]
listen_addr = "127.0.0.1:{port}"
enable_cookie_auth = false
parallel_cpu_threads = 3
[sync]
parallel_cpu_threads = 3
[tracing]
use_color = false
''')
    z = boot(directory, "z", ["-c", str(config), "start"])
    wait_ready(z, lambda: checked(port)["blocks"] == 0 and rpc(port, "getblocktemplate"))
    mine(port, 1)
    data = tempfile.mkdtemp(dir=directory.resolve(), prefix="lightwalletd-")
    # Local placeholders satisfy the indexer's CLI. Zebra's isolated RPC uses no credentials.
    l = boot(directory, "l", [
        "--grpc-bind-addr", f"127.0.0.1:{port+35}",
        "--http-bind-addr", f"127.0.0.1:{port+36}", "--data-dir", data,
        "--log-file", f"{data}/indexer.log", "--rpchost", "127.0.0.1",
        "--rpcport", str(port), "--rpcuser", "local", "--rpcpassword", "local",
        "--no-tls-very-insecure",
    ])
    wait_ready(l, lambda: probe(port)["indexed_height"] == 1)
    if count > 1:
        mine(port, count - 1)
    wait_ready(l, lambda: probe(port)["indexed_height"] == count)


def probe(port):
    return json.loads(subprocess.check_output(
        ["./probe", str(port+35)], stderr=subprocess.PIPE, text=True,
    ))


def stop():
    for fixture, port in FIXTURES.items():
        for role, exe in PROGRAMS.items():
            path = Path(fixture, f"{role}.pid")
            if not path.exists():
                continue
            pid = int(path.read_text())
            proc = Path("/proc", str(pid))
            try:
                fd = os.pidfd_open(pid)
            except ProcessLookupError:
                continue
            try:
                args = (proc / "cmdline").read_bytes().split(b"\x00")
                if not args[0]:
                    continue
                tag = f"127.0.0.1:{port+35}" if role == "l" else f"{fixture}/zebra.toml"
                if ((proc / "exe").resolve() != Path(exe).resolve() or
                        (proc / "cwd").resolve() != Path.cwd() or tag.encode() not in args):
                    raise RuntimeError(f"Refusing to stop unrelated PID {pid}")
                signal.pidfd_send_signal(fd, signal.SIGTERM)
                if not select.select([fd], [], [], 30)[0]:
                    raise TimeoutError(f"{exe} did not terminate")
                print(f"Stopped {fixture} {exe}")
            finally:
                os.close(fd)


def sha(path):
    return hashlib.sha256(Path(path).read_bytes()).hexdigest()


def command(*args):
    return subprocess.check_output(args, text=True)


def endpoints(upgrade, port):
    zpid = int(Path(upgrade, "z.pid").read_text())
    lpid = int(Path(upgrade, "l.pid").read_text())
    assert Path(f"/proc/{zpid}/exe").resolve() == Path("zebrad").resolve()
    assert Path(f"/proc/{lpid}/exe").resolve() == Path("home/go/bin/lightwalletd").resolve()
    listeners = command("ss", "-nltpH").splitlines()
    for pid, ports in [(zpid, [port, port+1]), (lpid, [port+35, port+36])]:
        actual = sorted(line.split()[3] for line in listeners if f"pid={pid}," in line)
        assert actual == [f"127.0.0.1:{p}" for p in ports], actual
    return [f"127.0.0.1:{p}" for p in [port, port+1, port+35, port+36]]


def audit(upgrade, port):
    info = checked(port)
    height = info["blocks"]
    grpc = json.loads(command("./probe", str(port+35)))
    assert info["bestblockhash"] == grpc["tip_hash"]
    assert height == grpc["indexed_height"] == grpc["consensus_tip_height"]
    assert info["consensus"]["chaintip"] == grpc["branch_id"]
    assert all(v["activationheight"] == 1 and v["status"] == "active"
               for v in info["upgrades"].values())
    versions = set()
    for h in range(1, height+1):
        block = rpc(port, "getblock", [str(h), 2])
        assert block["height"] == h and len(block["tx"]) == 1
        tx = block["tx"][0]
        if tx["version"] == 7:
            assert tx["coinbase"]["blockHeight"] == h
        else:
            assert len(tx["vin"]) == 1 and "coinbase" in tx["vin"][0]
        assert len(tx["ironwood"]["actions"]) == 1
        versions.add(tx["version"])
    assert checked(port)["blocks"] == height
    return {
        "upgrades_through": info["upgrades"][grpc["branch_id"]]["name"],
        "activation_height": 1,
        "regtest_genesis": REGTEST_GENESIS,
        "peer_count": 0,
        "mempool_count": 0,
        "coinbase_count": height,
        "coinbase_versions": sorted(versions),
        "non_coinbase_count": 0,
        "ironwood_zatoshis": next(p["chainValueZat"] for p in info["valuePools"]
                                  if p["id"] == "ironwood"),
        "listeners": endpoints(upgrade, port),
        "grpc": grpc,
    }


def verify():
    module = command("go/bin/go", "version", "-m", "home/go/bin/lightwalletd")
    source = next(l.split()[1:] for l in module.splitlines() if l.strip().startswith("mod\t"))
    assert source == ["github.com/zcash/lightwalletd", "v0.7.0", "h1:IMrvDHHMaVduE4lI7tFA1qcwZ/yiMXo4cUTPZdD4Izg="]
    print(json.dumps({
        "utc": datetime.datetime.now(datetime.timezone.utc).isoformat(),
        "lightwalletd_module": source,
        "go_version": module.splitlines()[0].split()[-1],
        "sha256": {p: sha(p) for p in ["zebrad", "home/go/bin/lightwalletd"]},
        "fixtures": [audit("NU6_3", 19032), audit("NU8", 19132)],
    }, indent=2))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("command", choices=[
        "start", "verify", "include", "signed-tips", "recommended-tips", "hello-tips", "stop",
    ])
    parser.add_argument("work", type=Path)
    parser.add_argument("--blocks", type=int, default=110)
    args = parser.parse_args()
    if not __debug__ or os.geteuid() == 0 or not 1 <= args.blocks <= 1000:
        sys.exit("Run unprivileged with assertions enabled and a block count from 1 to 1000.")
    os.umask(0o077)
    os.chdir(args.work)
    here = Path.cwd()
    if here.stat().st_uid != os.getuid() or here.stat().st_mode & 0o077:
        sys.exit("Use the private directory created by prepare.sh.")
    os.environ.clear()
    os.environ.update(PATH="/usr/bin:/bin", HOME=str(here/"home"), TMPDIR=str(here/"tmp"),
                      RAYON_NUM_THREADS="5", GOMAXPROCS="3", GOTELEMETRY="off")
    if args.command == "stop":
        stop()
        return
    subprocess.run(["sha256sum", "--check", "--status", "regtest.sha256"], check=True)
    if args.command == "include":
        print(json.dumps(include(json.load(sys.stdin))))
        return
    if args.command in ("signed-tips", "recommended-tips", "hello-tips"):
        print(json.dumps(signed_tips(json.load(sys.stdin), recommended=args.command != "signed-tips",
                                     hello=args.command == "hello-tips")))
        return
    if args.command == "start":
        for port in FIXTURES.values():
            for offset in (0, 1, 35, 36):
                with socket.socket() as sock:
                    sock.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
                    sock.bind(("127.0.0.1", port+offset))
        try:
            with concurrent.futures.ThreadPoolExecutor(2) as pool:
                tasks = [pool.submit(start, k, v, args.blocks) for k, v in FIXTURES.items()]
                for future in tasks:
                    future.result()
            verify()
        except BaseException:
            stop()
            raise
    else:
        verify()


if __name__ == "__main__":
    main()
