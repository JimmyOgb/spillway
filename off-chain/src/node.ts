import { existsSync } from "node:fs";

import { config as loadDotenv } from "dotenv";
import {
  BlockfrostProvider,
  customNetwork,
  KoiosProvider,
  MeshWallet,
  type NetworkInput,
  YaciProvider,
} from "@meshsdk/core";

import { SpillwayContract } from "./spillway/contract.js";
import { chainTime } from "./settings.js";

const NETWORK_IDS = { preview: 0, preprod: 0, mainnet: 1 } as const;
export type Network = keyof typeof NETWORK_IDS;

const demeterUrl = (network: Network, apiKey: string) =>
  `https://${apiKey}.cardano-${network}.blockfrost-m1.demeter.run/api/v0`;

export type ChainProvider = BlockfrostProvider | KoiosProvider | YaciProvider;

export type ProviderConfig =
  | { kind: "yaci"; url: string; adminUrl?: string }
  | { kind: "blockfrost"; keyOrUrl: string }
  | { kind: "koios"; network: Network; token?: string };

export type SpillwayEnv = {
  network: Network;
  networkId: 0 | 1;
  provider: ProviderConfig;
  mnemonic: string[];
};

export type EnvResult =
  | { ok: true; env: SpillwayEnv }
  | { ok: false; missing: string[] };

/**
 * Resolve provider configuration from environment variables without requiring
 * a mnemonic (safe for read-only Preprod queries & frontend/API inspection).
 *
 * Priority:
 *   1. `INDEXER_URL` set (or `SPILLWAY_PROVIDER=yaci`) -> local Yaci DevKit
 *   2. `BLOCKFROST_PROJECT_ID` or `DEMETER_API_KEY` set -> Blockfrost / Demeter
 *   3. Fallback -> Koios zero-key public API (`preprod` by default)
 */
export function resolveProviderConfig(
  rawEnv: Record<string, string | undefined> = process.env,
): { network: Network; networkId: 0 | 1; provider: ProviderConfig } {
  const rawNet = (rawEnv.CARDANO_NETWORK ?? "preprod").trim();
  const network: Network = rawNet in NETWORK_IDS ? (rawNet as Network) : "preprod";
  const networkId = NETWORK_IDS[network];
  const explicit = (rawEnv.SPILLWAY_PROVIDER ?? "").trim().toLowerCase();

  const indexerUrl = (rawEnv.INDEXER_URL ?? "").trim();
  const adminUrl = (rawEnv.YACI_ADMIN_URL ?? "").trim();
  const bfProjectId = (rawEnv.BLOCKFROST_PROJECT_ID ?? "").trim();
  const demeterKey = (rawEnv.DEMETER_API_KEY ?? "").trim();
  const koiosToken = (rawEnv.KOIOS_TOKEN ?? "").trim();

  if (explicit === "yaci" || (explicit === "" && indexerUrl !== "")) {
    return {
      network,
      networkId,
      provider: {
        kind: "yaci",
        url: indexerUrl || "http://localhost:8080/api/v1/",
        adminUrl: adminUrl || undefined,
      },
    };
  }

  if (
    explicit === "blockfrost" ||
    (explicit === "" && (bfProjectId !== "" || demeterKey !== ""))
  ) {
    if (bfProjectId !== "") {
      return {
        network,
        networkId,
        provider: { kind: "blockfrost", keyOrUrl: bfProjectId },
      };
    }
    if (demeterKey !== "") {
      return {
        network,
        networkId,
        provider: {
          kind: "blockfrost",
          keyOrUrl: demeterUrl(network, demeterKey),
        },
      };
    }
  }

  return {
    network,
    networkId,
    provider: {
      kind: "koios",
      network,
      ...(koiosToken ? { token: koiosToken } : {}),
    },
  };
}

export function loadEnv(
  envFiles = ["../.env", ".env.local", ".env"],
): EnvResult {
  for (const path of envFiles) {
    if (existsSync(path)) loadDotenv({ path, override: false });
  }

  const rawNet = (process.env.CARDANO_NETWORK ?? "preprod").trim();
  const missing: string[] = [];
  if (!(rawNet in NETWORK_IDS)) {
    missing.push("CARDANO_NETWORK (one of preview|preprod|mainnet)");
  }

  const { network, networkId, provider } = resolveProviderConfig(process.env);
  const mnemonicRaw = (process.env.MNEMONIC ?? "").trim();
  if (!mnemonicRaw) {
    missing.push("MNEMONIC");
  }

  if (missing.length > 0) return { ok: false, missing };

  return {
    ok: true,
    env: {
      network,
      networkId,
      provider,
      mnemonic: mnemonicRaw.split(/\s+/),
    },
  };
}

export function createProvider(config: ProviderConfig): ChainProvider {
  if (config.kind === "yaci") {
    return config.adminUrl
      ? new YaciProvider(config.url, config.adminUrl)
      : new YaciProvider(config.url);
  }
  if (config.kind === "blockfrost") {
    return new BlockfrostProvider(config.keyOrUrl);
  }
  const koiosNet =
    config.network === "mainnet"
      ? "api"
      : config.network === "preview"
        ? "preview"
        : "preprod";
  return config.token
    ? new KoiosProvider(koiosNet, config.token)
    : new KoiosProvider(koiosNet);
}

export async function resolveNetwork(
  env: Pick<SpillwayEnv, "network" | "provider">,
  provider: ChainProvider,
): Promise<NetworkInput> {
  if (env.provider.kind !== "yaci") return env.network;

  let slotLengthMs = 1000;
  let epochLength = 432000;
  let magic: number | undefined;
  try {
    const genesis = await (provider as YaciProvider).get("genesis");
    if (Number(genesis?.slot_length) > 0) {
      slotLengthMs = Number(genesis.slot_length) * 1000;
    }
    if (Number(genesis?.epoch_length) > 0) {
      epochLength = Number(genesis.epoch_length);
    }
    if (Number.isSafeInteger(genesis?.network_magic)) {
      magic = genesis.network_magic;
    }
  } catch {
    // Yaci Store may omit /genesis; keep 1s slots.
  }

  const block = await (provider as YaciProvider).get("blocks/latest");
  const slot = Number(block?.slot);
  const time = Number(block?.time);
  if (!Number.isFinite(slot) || !Number.isFinite(time)) {
    throw new Error("The devnet returned no latest block to derive its slot timing");
  }

  return customNetwork({
    name: "devnet",
    magic,
    systemStart: time * 1000 - slot * slotLengthMs,
    slotLengthMs,
    epochLength,
  });
}

export async function createWalletFromEnv(env: SpillwayEnv): Promise<{
  wallet: MeshWallet;
  provider: ChainProvider;
}> {
  const provider = createProvider(env.provider);
  const wallet = new MeshWallet({
    networkId: env.networkId,
    fetcher: provider,
    submitter: provider,
    key: { type: "mnemonic", words: env.mnemonic },
  });
  await wallet.init();
  return { wallet, provider };
}

export async function createSpillwayContractFromEnv(env: SpillwayEnv): Promise<{
  contract: SpillwayContract;
  wallet: MeshWallet;
  provider: ChainProvider;
}> {
  const { wallet, provider } = await createWalletFromEnv(env);
  const network = await resolveNetwork(env, provider);
  const contract = new SpillwayContract({
    provider,
    network,
    wallet,
    networkId: env.networkId,
  });
  return { contract, wallet, provider };
}

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function waitForTx(
  provider: ChainProvider,
  txHash: string,
  address?: string,
  timeoutMs = 180_000,
): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      if (
        (await provider.fetchUTxOs(txHash)).length > 0 &&
        (address === undefined ||
          (await provider.fetchAddressUTxOs(address)).some(
            (u) => u.input.txHash === txHash,
          ))
      ) {
        return;
      }
    } catch {
      // not indexed yet
    }
    await wait(2000);
  }
  throw new Error(`tx ${txHash} was not confirmed in time`);
}

export async function waitUntil(
  provider: ChainProvider,
  time: number,
  timeoutMs = 600_000,
): Promise<void> {
  const ms = time - Date.now();
  if (ms > 0) await wait(ms);
  const deadline = Date.now() + timeoutMs;
  while ((await chainTime(provider as YaciProvider)) < time) {
    if (Date.now() > deadline) {
      throw new Error("the chain did not advance in time");
    }
    await wait(2000);
  }
}

export async function topupOnDevnet(
  provider: ChainProvider,
  address: string,
  ada: string,
): Promise<boolean> {
  if (provider instanceof YaciProvider) {
    await provider.addressTopup(address, ada);
    return true;
  }
  return false;
}
