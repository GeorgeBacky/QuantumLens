import { glob, lstat, readFile } from "node:fs/promises";
import { join, sep } from "node:path";

// Minimal transport fixtures have no Next build manifest. Full production
// inventories are exercised separately in stage-site.test.mjs.
export async function loadFixture(directory) {
  const files = new Map();
  for await (const path of glob("**/*.*", { cwd: directory })) {
    if (path.endsWith(".tmp") || path.endsWith(".json")) continue;
    if (!(await lstat(join(directory, path))).isFile()) continue;
    files.set(path.split(sep).join("/"), await readFile(join(directory, path)));
  }
  const data = await readFile(join(directory, "network/summary.json")).catch(() => null);
  return { files, data };
}
