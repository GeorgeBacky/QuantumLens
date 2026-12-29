import * as z from "zod/mini";

// The only document the dashboard can consume. No free text, wallet identifiers
// or raw upstream objects cross the server boundary.
const count = z.int().check(z.gte(0));
const height = z.int().check(z.gt(0), z.lte(4294967295));
const balance = z.number().check(z.gte(0), z.lte(21000000));
const delta = z.nullable(z.number().check(z.gte(-21000000), z.lte(21000000)));
const time = z.int().check(z.gte(1477612800000), z.lt(8640000000000000));
export const utcDay = 86400000;
export const maxAge = 6 * 60000;
export const maxSnapshotBytes = 64 * 1024;
export const poolNames = ["ironwood", "sapling", "orchard", "sprout"] as const;
const shape = z.strictObject({
  observedAt: time,
  delayed: z.boolean(),
  height,
  transactions24h: z.nullable(count),
  blocks24h: z.nullable(count),
  pending: z.nullable(count),
  tip: z.optional(
    z.nullable(
      z.strictObject({
        height,
        observedAt: time,
        branch: z.string().check(z.regex(/^[0-9A-F]{8}$/)),
      }),
    ),
  ),
  saplingHistory: z.optional(
    z
      .array(
        z.strictObject({
          date: z.iso.date(),
          balance,
        }),
      )
      .check(z.maxLength(90)),
  ),
  total: balance,
  shielded: balance,
  pools: z.strictObject({ ironwood: balance, sapling: balance, orchard: balance, sprout: balance }),
  deltas: z.strictObject({
    ironwood: delta,
    sapling: delta,
    orchard: delta,
    sprout: delta,
    shielded: delta,
  }),
  days: z
    .array(z.strictObject({ date: z.iso.date(), incoming: balance, outgoing: balance }))
    .check(z.maxLength(30)),
  blocks: z
    .array(
      z.strictObject({ height, time, transactions: z.nullable(count), bytes: z.nullable(count) }),
    )
    .check(z.maxLength(15)),
});
export type Snapshot = z.infer<typeof shape>;
export function readSnapshot(input: unknown, now = Date.now()): Snapshot {
  const parsed = shape.safeParse(input);
  // Schema diagnostics can include upstream property names.
  if (!parsed.success) throw new Error("Invalid network summary");
  const data = parsed.data;
  const sum = poolNames.reduce((n, k) => n + data.pools[k], 0);
  const midnight = Math.floor(data.observedAt / utcDay) * utcDay;
  if (
    data.total <= 0 ||
    data.shielded > data.total ||
    Math.abs(sum - data.shielded) > 0.01 ||
    data.observedAt > now + 60000 ||
    (data.tip &&
      (data.tip.observedAt > now + 60000 ||
        Math.abs(data.tip.observedAt - data.observedAt) > maxAge ||
        Math.abs(data.tip.height - data.height) > 100)) ||
    data.saplingHistory?.some(
      (row, i, rows) =>
        Date.parse(row.date) >= midnight ||
        Date.parse(row.date) < midnight - 90 * utcDay ||
        row.date <= (rows[i - 1]?.date ?? ""),
    ) ||
    data.blocks.some(
      (b, i) =>
        b.height > data.height ||
        b.time > now + 7200000 ||
        (i > 0 && b.height >= (data.blocks[i - 1]?.height ?? 0)),
    ) ||
    data.days.some(
      (d, i) =>
        d.date >= new Date(data.observedAt).toISOString().slice(0, 10) ||
        (i > 0 && d.date <= (data.days[i - 1]?.date ?? "")),
    )
  )
    throw new Error("Inconsistent network summary");
  return data;
}

// Bound the decoded stream even when Content-Length is absent or compressed.
export async function readBoundedJson(
  response: Response,
  limit: number,
  allowPlainText = false,
): Promise<unknown> {
  const reader = response.body?.getReader();
  if (!reader) throw new Error("Missing network response");
  try {
    const type = response.headers.get("content-type")?.split(";")[0]?.trim().toLowerCase();
    if (
      response.status !== 200 ||
      (type !== "application/json" && !(allowPlainText && type === "text/plain"))
    )
      throw new Error();
    const bytes = new Uint8Array(limit);
    let size = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (size + value.byteLength > limit) throw new Error();
      bytes.set(value, size);
      size += value.byteLength;
    }
    return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes.subarray(0, size)));
  } catch {
    await reader.cancel().catch(() => {});
    throw new Error("Invalid network response");
  } finally {
    reader.releaseLock();
  }
}

export async function readSnapshotResponse(
  response: Response,
  now = Date.now(),
): Promise<Snapshot> {
  // Some static previews serve the same-origin JSON file as plain text.
  return readSnapshot(await readBoundedJson(response, maxSnapshotBytes, true), now);
}
