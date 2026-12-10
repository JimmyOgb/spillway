import {
  createProvider,
  loadEnv,
  resolveNetwork,
  resolveProviderConfig,
} from "./node.js";
import { getSpillwayValidators, hasBundledBlueprint, SpillwayContract } from "./spillway/contract.js";

async function main() {
  const cmd = process.argv[2] ?? "status";
  const { network, networkId, provider: providerCfg } = resolveProviderConfig();

  console.log(`Spillway Off-Chain CLI`);
  console.log(`Network: ${network} (networkId=${networkId})`);
  console.log(`Provider: ${providerCfg.kind}`);
  console.log(`Blueprint bundled: ${hasBundledBlueprint()}`);

  if (hasBundledBlueprint()) {
    const v = getSpillwayValidators();
    console.log(
      `Validators loaded: waterfall_split (${v.waterfallSplit.length} chars), milestone_escrow (${v.milestoneEscrow.length} chars), linear_vesting (${v.linearVesting.length} chars)`,
    );
  }

  if (cmd === "addresses") {
    const provider = createProvider(providerCfg);
    const resolvedNet = await resolveNetwork({ network, provider: providerCfg }, provider).catch(
      () => network,
    );
    const contract = new SpillwayContract({
      provider,
      network: resolvedNet,
      wallet: undefined as never,
      networkId,
    });
    console.log(JSON.stringify(contract.getAddresses(), null, 2));
    return;
  }

  const envRes = loadEnv();
  if (!envRes.ok) {
    console.log(`Wallet env status: missing ${envRes.missing.join(", ")}`);
  } else {
    console.log(`Wallet env status: ready`);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
