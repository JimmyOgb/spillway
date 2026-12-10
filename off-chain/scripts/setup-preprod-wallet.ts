import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { MeshWallet } from "@meshsdk/core";

const here = dirname(fileURLToPath(import.meta.url));
const envLocalPath = resolve(here, "..", ".env.local");

function parseEnvFile(path: string): Record<string, string> {
  if (!existsSync(path)) return {};
  const out: Record<string, string> = {};
  for (const line of readFileSync(path, "utf-8").split(/\r?\n/)) {
    const m = /^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/.exec(line);
    if (m) out[m[1]!] = m[2]!.trim().replace(/^["']|["']$/g, "");
  }
  return out;
}

async function main() {
  const existing = parseEnvFile(envLocalPath);
  let words: string[];

  if (existing.MNEMONIC && existing.MNEMONIC.split(/\s+/).length >= 12) {
    words = existing.MNEMONIC.split(/\s+/);
    console.log("Using existing MNEMONIC in off-chain/.env.local");
  } else {
    const brewed = MeshWallet.brew();
    words = Array.isArray(brewed) ? brewed : String(brewed).split(/\s+/);
    const lines: string[] = [];
    if (existsSync(envLocalPath)) {
      for (const line of readFileSync(envLocalPath, "utf-8").split(/\r?\n/)) {
        if (!/^\s*MNEMONIC\s*=/.test(line) && line !== "") {
          lines.push(line);
        }
      }
    }
    lines.push(`MNEMONIC="${words.join(" ")}"`);
    writeFileSync(envLocalPath, `${lines.join("\n")}\n`, "utf-8");
    console.log("Generated fresh Preprod deployer mnemonic and saved to off-chain/.env.local (gitignored).");
  }

  const wallet = new MeshWallet({
    networkId: 0,
    key: { type: "mnemonic", words },
  });
  await wallet.init();
  const deployerAddress = await wallet.getChangeAddress();

  console.log("\n=== Cardano Preprod Deployer Address ===");
  console.log(deployerAddress);
  console.log("=========================================");
  console.log("Fund this address via the official Cardano Preprod Faucet:");
  console.log("https://docs.cardano.org/cardano-testnets/tools/faucet/");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
