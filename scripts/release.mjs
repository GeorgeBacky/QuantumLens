import { createHash, createPublicKey, verify } from "node:crypto";
import { copyFile, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import sdkPackage from "../packages/core/package.json" with { type: "json" };

const version = sdkPackage.version;
const archive = `quantumlens-core-${version}.tgz`;
const html = "QuantumLens.html";
const manifestName = "quantumlens-release.json";
const directory = fileURLToPath(new URL("../dist/release/", import.meta.url));

function hash(bytes) {
  if (!bytes.length) throw new Error("Cannot package an empty artifact.");
  return createHash("sha256").update(bytes).digest("hex");
}

// Fixed filenames and version come from this checkout, never from downloaded JSON.
export function buildManifest({ sdk, offline }) {
  const contents = {
    package: sdkPackage.name,
    version,
    sha256: { [html]: hash(offline), [archive]: hash(sdk) },
  };
  return Buffer.from(`${JSON.stringify(contents, null, 2)}\n`);
}

export function checkManifest(artifacts, manifest, proof) {
  if (!buildManifest(artifacts).equals(manifest)) throw new Error("Release manifest mismatch.");
  if (proof === undefined) return;
  const { publicKey, signature } = proof;
  if (
    publicKey?.type !== "public" ||
    publicKey.asymmetricKeyType !== "ed25519" ||
    !Buffer.isBuffer(signature) ||
    signature.length !== 64 ||
    !verify(null, manifest, publicKey, signature)
  )
    throw new Error("Invalid release signature.");
}

async function main([command, keyPath, inputDirectory, ...other]) {
  if (
    other.length ||
    !["prepare", "check", "verify"].includes(command) ||
    (command === "verify" ? !keyPath : keyPath || inputDirectory)
  )
    throw new Error(
      "Expected prepare, check, or verify <trusted-public-key.pem> [release-directory].",
    );
  const base = inputDirectory ?? directory;
  const path = join(base, manifestName);
  if (command === "prepare") {
    await copyFile(new URL("../apps/web/out/QuantumLens.html", import.meta.url), join(base, html));
  }
  const artifacts = {
    sdk: await readFile(join(base, archive)),
    offline: await readFile(join(base, html)),
  };
  if (command === "prepare") await writeFile(path, buildManifest(artifacts));
  const manifest = await readFile(path);
  if (command === "verify") {
    const pem = await readFile(keyPath, "utf8");
    if (!pem.trimStart().startsWith("-----BEGIN PUBLIC KEY-----"))
      throw new Error("Expected an independently trusted public key in SPKI PEM format.");
    checkManifest(artifacts, manifest, {
      publicKey: createPublicKey(pem),
      signature: await readFile(`${path}.sig`),
    });
    console.log(
      `Verified SDK ${version} and offline HTML against the supplied Ed25519 public key.`,
    );
    return;
  }
  checkManifest(artifacts, manifest);
  console.log(`Matched SDK ${version} and offline HTML checksums. No publisher signature checked.`);
}

if (import.meta.main) await main(process.argv.slice(2));
