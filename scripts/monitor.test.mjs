import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { createServer } from "node:http";
import test from "node:test";

async function read(server, ...extra) {
  const child = spawn(process.execPath, [
    "scripts/monitor.mjs",
    String(server.address().port),
    "--once",
    ...extra,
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
}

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
    seen.push([
      req.method,
      req.url,
      req.headers.cookie,
      req.headers.referer,
      req.headers.authorization,
      JSON.parse(body),
    ]);
    res.writeHead(200, { "content-type": "application/json" });
    res.end(JSON.stringify({ result, error: null, id: 1 }));
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => server.close());
  const sample = await read(server);
  assert.equal(sample.code, 0);
  assert.deepEqual(seen, [
    [
      "POST",
      "/",
      undefined,
      undefined,
      undefined,
      { jsonrpc: "2.0", id: 1, method: "getblockchaininfo", params: [] },
    ],
  ]);
  assert.match(sample.output, /3720123/);
  assert.doesNotMatch(sample.output, /unrelated/);
  assert.equal(JSON.parse(sample.output).branchComparison, "match");
  assert.equal(JSON.parse(sample.output).referenceUpgrade, "NU8");
  result.consensus.chaintip = "unknown-term";
  result.estimatedheight = 4294967296;
  const missing = await read(server);
  assert.equal(JSON.parse(missing.output).branchComparison, "unavailable");
  assert.equal(JSON.parse(missing.output).estimatedHeight, null);
  assert.doesNotMatch(missing.output, /unknown-term/);
  result.consensus.chaintip = "77190ad9";
  assert.equal(JSON.parse((await read(server)).output).branchComparison, "mismatch");
  result = { ...result, chain: "test" };
  const invalid = await read(server);
  assert.equal(invalid.code, 1);
  assert.doesNotMatch(invalid.output, /3720123|unrelated/);
});

test("the monitor rejects surplus arguments, redirects, wrong media types and large replies privately", async (t) => {
  const body = JSON.stringify({ result: { chain: "main", blocks: 3720123 }, id: 1, error: null });
  const calls = [];
  let reply;
  const server = createServer((req, res) => {
    calls.push(req.url);
    res.writeHead(reply.status ?? 200, {
      "content-type": reply.type ?? "application/json; charset=utf-8",
      location: "/private-example",
    });
    res.end(reply.body ?? body);
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => server.close());
  reply = {};
  const invalid = await read(server, "private-example");
  assert.equal(invalid.code, 1);
  assert.match(invalid.output, /usage/i);
  assert.doesNotMatch(invalid.output, /private-example/);
  assert.deepEqual(calls, []);
  for (reply of [
    { status: 302 },
    { status: 206 },
    { type: "text/html" },
    { body: "private-example" },
    { body: body.padEnd(65537) },
  ]) {
    const result = await read(server);
    assert.equal(result.code, 1);
    assert.match(result.output, /No valid mainnet observation/);
    assert.doesNotMatch(result.output, /private-example|3720123|file:|node:/);
  }
  assert.deepEqual(calls, Array(5).fill("/"));
});
