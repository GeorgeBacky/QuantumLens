import { createHash } from "node:crypto";
import { once } from "node:events";
import { lstat, mkdir, mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { basename, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { collectSite, StageError } from "../apps/web/scripts/deployment.mjs";
import { createPreviewServer } from "../apps/web/scripts/serve.mjs";
import { verifyPreview } from "../apps/web/scripts/verify-host.mjs";

const output = fileURLToPath(new URL("../apps/web/out", import.meta.url));
const dist = fileURLToPath(new URL("../dist", import.meta.url));

async function verifyCopy(inventory, site) {
  const server = await createPreviewServer({ directory: site });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  try {
    const base = `http://127.0.0.1:${server.address().port}`;
    return await verifyPreview(base, inventory);
  } catch {
    throw new StageError("Staged preview failed verification. Run pnpm check:preview.");
  } finally {
    server.close();
  }
}

export async function stageSite({ source = output, destination = dist } = {}) {
  const { files, data } = await collectSite(source);
  await mkdir(destination, { recursive: true });
  if (!(await lstat(destination)).isDirectory())
    throw new StageError("Expected a staging directory.");
  const parent = await realpath(destination);
  const run = await mkdtemp(join(parent, "beta-"));
  const site = join(run, "site");
  try {
    const inventory = [];
    for (const path of [...files.keys()].sort()) {
      const target = join(site, path);
      await mkdir(dirname(target), { recursive: true });
      const bytes = files.get(path);
      await writeFile(target, bytes, { flag: "wx" });
      inventory.push(`${createHash("sha256").update(bytes).digest("hex")}  site/${path}\n`);
    }
    if (data) await writeFile(join(site, "network/summary.json"), data, { flag: "wx" });
    const verified = await verifyCopy({ files, data }, site);
    // The local HTTP preview intentionally does not serve deployment metadata.
    if (
      verified !== files.size - 1 ||
      !(await readFile(join(site, "_headers"))).equals(files.get("_headers"))
    )
      throw new StageError("Incomplete staged copy.");
    await writeFile(join(run, "site.sha256"), inventory.join(""), { flag: "wx" });
    return { run, verified, hashed: inventory.length, bundled: data !== null };
  } catch (error) {
    // Only clean up this invocation's fresh, incomplete staging directory.
    if ((await realpath(run)) === run && dirname(run) === parent)
      await rm(run, { recursive: true });
    throw error;
  }
}

if (import.meta.main) {
  try {
    if (process.argv.length !== 2) throw new StageError("Site staging takes no arguments.");
    const { run, verified, hashed, bundled } = await stageSite();
    const path = `dist/${basename(run)}`;
    console.log(`Verified ${verified} static preview files in ${path}/site/`);
    console.log(`Wrote ${hashed} checksums including _headers to ${path}/site.sha256`);
    console.log(
      bundled
        ? "Bundled a validated network summary outside the static checksums."
        : "Network data is not bundled.",
    );
  } catch (error) {
    console.error(
      error instanceof StageError
        ? error.message
        : "Could not stage site. Check the build and output directory.",
    );
    process.exitCode = 1;
  }
}
