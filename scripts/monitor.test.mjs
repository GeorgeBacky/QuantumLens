import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { createServer } from "node:http";
import test from "node:test";

test("the node monitor only requests public chain metadata and never prints unrecognized fields", async (t) => {
  const seen = [];
  let result = {
    chain: "main",
    blocks: 3720123,
    estimatedheight: 3720124,
    extra: "unrelated",
    consensus: { chaintip: "42e13092", nextblock: "77190ad9" },
  };
  const server = createServer(async (req, res) => {
    let body = "";
    for await (const part of req) body += part;
    seen.push(JSON.parse(body));
    res.writeHead(200, { "content-type": "application/json" });
    res.end(JSON.stringify({ result, error: null, id: 1 }));
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => server.close());
  const read = async () => {
    const child = spawn(process.execPath, [
      "scripts/monitor.mjs",
      String(server.address().port),
      "--once",
    ]);
    let output = "";
    child.stdout.on("data", (b) => {
      output += b;
    });
    child.stderr.on("data", (b) => {
      output += b;
    });
    const [code] = await once(child, "close");
    return { code, output };
  };
  const sample = await read();
  assert.equal(sample.code, 0);
  assert.deepEqual(seen, [{ jsonrpc: "2.0", id: 1, method: "getblockchaininfo", params: [] }]);
  assert.match(sample.output, /3720123/);
  assert.doesNotMatch(sample.output, /unrelated/);
  assert.equal(JSON.parse(sample.output).branchComparison, "match");
  assert.equal(JSON.parse(sample.output).referenceUpgrade, "NU8");
  result.consensus.chaintip = "unknown-term";
  const missing = await read();
  assert.equal(JSON.parse(missing.output).branchComparison, "unavailable");
  assert.doesNotMatch(missing.output, /unknown-term/);
  result.consensus.chaintip = "77190ad9";
  assert.equal(JSON.parse((await read()).output).branchComparison, "mismatch");
  result = { ...result, chain: "test" };
  const invalid = await read();
  assert.equal(invalid.code, 1);
  assert.doesNotMatch(invalid.output, /3720123|unrelated/);
});
