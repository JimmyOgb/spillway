"use client";

import preprodJson from "../../../deployments/preprod.json";
import plutusJson from "../../../blueprint/plutus.json";
import {
  aggregatePayoutsByAddress,
  computeWaterfallBreakdown,
  type AssetClass,
  type CredentialSpec,
  type EscrowDatum,
  type EscrowState,
  type JuniorSplit,
  type SettlementBreakdown,
  type WaterfallConfig,
  type WaterfallDatum,
} from "./spillwayDatum";

export type TxLifecycleStage =
  | "idle"
  | "building"
  | "signing"
  | "submitting"
  | "confirmed"
  | "error";

export type TxStatusUpdate = {
  stage: TxLifecycleStage;
  message: string;
  txHash?: string;
  explorerUrl?: string;
};

export type ConnectedCip30Wallet = {
  key: string;
  name: string;
  networkId: number;
  changeAddress: string;
  lovelace: string;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  wallet: any;
};

const MIN_ADA_LOVELACE = 2_000_000n;
const CONTINUING_MIN_ADA = 4_500_000n;

function findValidatorCode(suffix: string): string {
  const v = plutusJson.validators.find(
    (item) => item.title === suffix || item.title.endsWith(`.${suffix}`),
  );
  if (!v) {
    throw new Error(`Validator ${suffix} not found in blueprint/plutus.json`);
  }
  return v.compiledCode;
}

function toByteArrayHex(input: string, stringToHex: (s: string) => string): string {
  if (/^[0-9a-fA-F]*$/.test(input) && input.length % 2 === 0 && input.length > 0) {
    return input.toLowerCase();
  }
  return stringToHex(input);
}

function assetToUnit(asset: AssetClass): string {
  if (!asset.policyId) return "lovelace";
  return `${asset.policyId}${asset.assetNameHex}`;
}

function buildValueForAsset(
  asset: AssetClass,
  amount: bigint,
  minAda = MIN_ADA_LOVELACE,
): Record<string, bigint> {
  if (!asset.policyId) {
    return { lovelace: amount };
  }
  return {
    lovelace: minAda,
    [assetToUnit(asset)]: amount,
  };
}

async function ensureBufferPolyfill() {
  if (typeof window !== "undefined" && typeof globalThis.Buffer === "undefined") {
    const { Buffer } = await import("buffer");
    globalThis.Buffer = Buffer;
  }
}

export async function getInstalledCip30Wallets(): Promise<
  Array<{ id: string; name: string; icon?: string }>
> {
  await ensureBufferPolyfill();
  const { BrowserWallet } = await import("@meshsdk/core");
  const list = BrowserWallet.getInstalledWallets();
  return list.map((w) => ({
    id: w.id ?? w.name,
    name: w.name,
    icon: w.icon,
  }));
}

export async function connectCip30Wallet(
  walletId: string,
): Promise<ConnectedCip30Wallet> {
  await ensureBufferPolyfill();
  const { BrowserWallet } = await import("@meshsdk/core");
  const wallet = await BrowserWallet.enable(walletId);
  const networkId = await wallet.getNetworkId();
  const changeAddress = await wallet.getChangeAddress();
  const lovelace = await wallet.getLovelace();
  return {
    key: walletId,
    name: walletId,
    networkId,
    changeAddress,
    lovelace,
    wallet,
  };
}

function formatWalletError(err: unknown): string {
  const msg = err instanceof Error ? err.message : String(err);
  const lower = msg.toLowerCase();
  if (lower.includes("user declined") || lower.includes("cancel") || lower.includes("reject")) {
    return "Wallet signature was cancelled by the user.";
  }
  if (lower.includes("insufficient") || lower.includes("utxo") || lower.includes("not enough")) {
    return "Insufficient tADA or UTxO balance in your Preprod wallet to cover the amount and fees.";
  }
  return msg;
}

async function createMeshHelpers() {
  const mesh = await import("@meshsdk/core");
  const provider = new mesh.KoiosProvider("preprod");
  const builder = new mesh.TxBuilder({
    network: "preprod",
    provider,
  });

  const credentialFromAddress = (bech32: string): CredentialSpec => {
    const parsed = mesh.deserializeAddress(bech32.trim());
    if (parsed.pubKeyHash) return { type: "key", hash: parsed.pubKeyHash };
    if (parsed.scriptHash) return { type: "script", hash: parsed.scriptHash };
    throw new Error(`Address has no payment credential: ${bech32}`);
  };

  const credentialToPlutusData = (cred: CredentialSpec) =>
    cred.type === "key" ? mesh.mConStr0([cred.hash]) : mesh.mConStr1([cred.hash]);

  const addressToPlutusData = (bech32: string) => {
    const parsed = mesh.deserializeAddress(bech32.trim());
    const payment = parsed.pubKeyHash
      ? mesh.mConStr0([parsed.pubKeyHash])
      : mesh.mConStr1([parsed.scriptHash]);
    let stake;
    if (parsed.stakeCredentialHash) {
      stake = mesh.mConStr0([mesh.mConStr0([mesh.mConStr0([parsed.stakeCredentialHash])])]);
    } else if (parsed.stakeScriptCredentialHash) {
      stake = mesh.mConStr0([mesh.mConStr0([mesh.mConStr1([parsed.stakeScriptCredentialHash])])]);
    } else {
      stake = mesh.mConStr1([]);
    }
    return mesh.mConStr0([payment, stake]);
  };

  const waterfallConfigToPlutusData = (config: WaterfallConfig) =>
    mesh.mConStr0([
      toByteArrayHex(config.vaultId, mesh.stringToHex),
      credentialToPlutusData(config.admin),
      mesh.mConStr0([config.asset.policyId, config.asset.assetNameHex]),
      addressToPlutusData(config.seniorRecipient),
      config.seniorCap,
      config.juniorSplits.map((s) =>
        mesh.mConStr0([addressToPlutusData(s.recipient), BigInt(s.bps)]),
      ),
      config.protocolFee,
      addressToPlutusData(config.treasuryAddress),
    ]);

  const waterfallDatumToPlutusData = (datum: WaterfallDatum) =>
    mesh.mConStr0([waterfallConfigToPlutusData(datum.config), datum.seniorPaid]);

  const escrowStateToPlutusData = (state: EscrowState) => {
    switch (state.tag) {
      case "Funded":
        return mesh.mConStr0([]);
      case "Submitted":
        return mesh.mConStr1([
          toByteArrayHex(state.proofHash, mesh.stringToHex),
          state.disputeDeadline,
        ]);
      case "Disputed":
        return mesh.mConStr2([]);
    }
  };

  const escrowDatumToPlutusData = (datum: EscrowDatum) =>
    mesh.mConStr0([
      toByteArrayHex(datum.escrowId, mesh.stringToHex),
      credentialToPlutusData(datum.client),
      addressToPlutusData(datum.clientAddress),
      credentialToPlutusData(datum.agency),
      credentialToPlutusData(datum.arbiter),
      mesh.mConStr0([datum.asset.policyId, datum.asset.assetNameHex]),
      datum.amount,
      datum.disputeWindowMs,
      waterfallConfigToPlutusData(datum.waterfall),
      escrowStateToPlutusData(datum.state),
    ]);

  return {
    mesh,
    provider,
    builder,
    credentialFromAddress,
    waterfallDatumToPlutusData,
    escrowDatumToPlutusData,
  };
}

async function signAndSubmitBuiltTx(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  built: any,
  onStatus: (status: TxStatusUpdate) => void,
): Promise<{ txHash: string; explorerUrl: string }> {
  onStatus({ stage: "signing", message: "Awaiting Wallet Signature..." });
  await built.sign();
  onStatus({ stage: "submitting", message: "Submitting to Preprod..." });
  await built.submit();
  const txHash = built.txHash as string;
  const explorerUrl = `https://preprod.cardanoscan.io/transaction/${txHash}`;
  onStatus({
    stage: "confirmed",
    message: "Confirmed on Cardano Preprod!",
    txHash,
    explorerUrl,
  });
  return { txHash, explorerUrl };
}

export async function createWaterfallVaultTx(
  connected: ConnectedCip30Wallet,
  params: {
    vaultId: string;
    depositLovelace: bigint;
    seniorRecipient: string;
    seniorCapLovelace: bigint;
    juniorSplits: JuniorSplit[];
    protocolFeeLovelace: bigint;
    asset: AssetClass;
  },
  onStatus: (status: TxStatusUpdate) => void,
): Promise<{ txHash: string; explorerUrl: string }> {
  try {
    onStatus({ stage: "building", message: "Building Waterfall Vault transaction..." });
    const { mesh, builder, credentialFromAddress, waterfallDatumToPlutusData } =
      await createMeshHelpers();

    const admin = credentialFromAddress(connected.changeAddress);
    const config: WaterfallConfig = {
      vaultId: params.vaultId,
      admin,
      asset: params.asset,
      seniorRecipient: params.seniorRecipient,
      seniorCap: params.seniorCapLovelace,
      juniorSplits: params.juniorSplits,
      protocolFee: params.protocolFeeLovelace,
      treasuryAddress: preprodJson.roleAddresses.treasury,
    };

    const datum: WaterfallDatum = { config, seniorPaid: 0n };
    const built = await builder.build(
      [
        mesh.output({
          address: preprodJson.addresses.waterfallAddress,
          value: buildValueForAsset(params.asset, params.depositLovelace),
          datum: {
            type: "inline",
            data: waterfallDatumToPlutusData(datum),
          },
          label: "waterfallVault",
        }),
      ],
      { payer: connected.wallet },
    );

    return await signAndSubmitBuiltTx(built, onStatus);
  } catch (err) {
    onStatus({ stage: "error", message: formatWalletError(err) });
    throw err;
  }
}

export async function fundMilestoneEscrowTx(
  connected: ConnectedCip30Wallet,
  params: {
    escrowId: string;
    agencyAddress: string;
    arbiterAddress: string;
    amountLovelace: bigint;
    disputeWindowMs: bigint;
    seniorRecipient: string;
    seniorCapLovelace: bigint;
    juniorSplits: JuniorSplit[];
    protocolFeeLovelace: bigint;
    asset: AssetClass;
  },
  onStatus: (status: TxStatusUpdate) => void,
): Promise<{ txHash: string; explorerUrl: string }> {
  try {
    onStatus({ stage: "building", message: "Building Milestone Escrow transaction..." });
    const { mesh, builder, credentialFromAddress, escrowDatumToPlutusData } =
      await createMeshHelpers();

    const clientCred = credentialFromAddress(connected.changeAddress);
    const agencyCred = credentialFromAddress(params.agencyAddress);
    const arbiterCred = credentialFromAddress(params.arbiterAddress);

    const datum: EscrowDatum = {
      escrowId: params.escrowId,
      client: clientCred,
      clientAddress: connected.changeAddress,
      agency: agencyCred,
      arbiter: arbiterCred,
      asset: params.asset,
      amount: params.amountLovelace,
      disputeWindowMs: params.disputeWindowMs,
      waterfall: {
        vaultId: `${params.escrowId}-wf`,
        admin: clientCred,
        asset: params.asset,
        seniorRecipient: params.seniorRecipient,
        seniorCap: params.seniorCapLovelace,
        juniorSplits: params.juniorSplits,
        protocolFee: params.protocolFeeLovelace,
        treasuryAddress: preprodJson.roleAddresses.treasury,
      },
      state: { tag: "Funded" },
    };

    const built = await builder.build(
      [
        mesh.output({
          address: preprodJson.addresses.milestoneEscrowAddress,
          value: buildValueForAsset(params.asset, params.amountLovelace),
          datum: {
            type: "inline",
            data: escrowDatumToPlutusData(datum),
          },
          label: "milestoneEscrow",
        }),
      ],
      { payer: connected.wallet },
    );

    return await signAndSubmitBuiltTx(built, onStatus);
  } catch (err) {
    onStatus({ stage: "error", message: formatWalletError(err) });
    throw err;
  }
}

export async function decodeWaterfallFromInlineDatumHex(
  inlineDatumHex: string,
): Promise<WaterfallDatum> {
  const mesh = await import("@meshsdk/core");
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const d = mesh.deserializeDatum(inlineDatumHex) as any;
  const cfg = d.fields[0];
  const parseCred = (c: { constructor: number; fields: Array<{ bytes: string }> }): CredentialSpec => ({
    type: c.constructor === 0 ? "key" : "script",
    hash: c.fields[0].bytes,
  });
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const parseAddr = (addrObj: any): string => mesh.serializeAddressObj(addrObj, 0);

  const vaultIdHex = cfg.fields[0].bytes as string;
  const admin = parseCred(cfg.fields[1]);
  const asset: AssetClass = {
    policyId: cfg.fields[2].fields[0].bytes,
    assetNameHex: cfg.fields[2].fields[1].bytes,
  };
  const seniorRecipient = parseAddr(cfg.fields[3]);
  const seniorCap = BigInt(cfg.fields[4].int);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const juniorSplits: JuniorSplit[] = cfg.fields[5].list.map((item: any) => ({
    recipient: parseAddr(item.fields[0]),
    bps: Number(item.fields[1].int),
  }));
  const protocolFee = BigInt(cfg.fields[6].int);
  const treasuryAddress = parseAddr(cfg.fields[7]);
  const seniorPaid = BigInt(d.fields[1].int);

  return {
    config: {
      vaultId: vaultIdHex,
      admin,
      asset,
      seniorRecipient,
      seniorCap,
      juniorSplits,
      protocolFee,
      treasuryAddress,
    },
    seniorPaid,
  };
}

export async function decodeEscrowFromInlineDatumHex(
  inlineDatumHex: string,
): Promise<EscrowDatum> {
  const mesh = await import("@meshsdk/core");
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const d = mesh.deserializeDatum(inlineDatumHex) as any;
  const parseCred = (c: { constructor: number; fields: Array<{ bytes: string }> }): CredentialSpec => ({
    type: c.constructor === 0 ? "key" : "script",
    hash: c.fields[0].bytes,
  });
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const parseAddr = (addrObj: any): string => mesh.serializeAddressObj(addrObj, 0);

  const cfg = d.fields[8];
  const waterfall: WaterfallConfig = {
    vaultId: cfg.fields[0].bytes,
    admin: parseCred(cfg.fields[1]),
    asset: {
      policyId: cfg.fields[2].fields[0].bytes,
      assetNameHex: cfg.fields[2].fields[1].bytes,
    },
    seniorRecipient: parseAddr(cfg.fields[3]),
    seniorCap: BigInt(cfg.fields[4].int),
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    juniorSplits: cfg.fields[5].list.map((item: any) => ({
      recipient: parseAddr(item.fields[0]),
      bps: Number(item.fields[1].int),
    })),
    protocolFee: BigInt(cfg.fields[6].int),
    treasuryAddress: parseAddr(cfg.fields[7]),
  };

  const stateRaw = d.fields[9];
  let state: EscrowState;
  if (stateRaw.constructor === 0) {
    state = { tag: "Funded" };
  } else if (stateRaw.constructor === 1) {
    state = {
      tag: "Submitted",
      proofHash: stateRaw.fields[0].bytes,
      disputeDeadline: BigInt(stateRaw.fields[1].int),
    };
  } else {
    state = { tag: "Disputed" };
  }

  return {
    escrowId: d.fields[0].bytes,
    client: parseCred(d.fields[1]),
    clientAddress: parseAddr(d.fields[2]),
    agency: parseCred(d.fields[3]),
    arbiter: parseCred(d.fields[4]),
    asset: {
      policyId: d.fields[5].fields[0].bytes,
      assetNameHex: d.fields[5].fields[1].bytes,
    },
    amount: BigInt(d.fields[6].int),
    disputeWindowMs: BigInt(d.fields[7].int),
    waterfall,
    state,
  };
}

export async function distributeWaterfallUtxoTx(
  connected: ConnectedCip30Wallet,
  utxoRef: { txHash: string; outputIndex: number },
  inlineDatumHex: string,
  onStatus: (status: TxStatusUpdate) => void,
): Promise<{ txHash: string; explorerUrl: string; breakdown: SettlementBreakdown }> {
  try {
    onStatus({ stage: "building", message: "Building Waterfall distribution..." });
    const { mesh, provider, builder, waterfallDatumToPlutusData } =
      await createMeshHelpers();
    const datum = await decodeWaterfallFromInlineDatumHex(inlineDatumHex);
    const utxos = await provider.fetchAddressUTxOs(
      preprodJson.addresses.waterfallAddress,
    );
    const vaultUtxo = utxos.find(
      (u) =>
        u.input.txHash === utxoRef.txHash &&
        u.input.outputIndex === utxoRef.outputIndex,
    );
    if (!vaultUtxo) {
      throw new Error("UTxO no longer exists on Preprod (already spent).");
    }

    const unit = assetToUnit(datum.config.asset);
    const available = BigInt(
      vaultUtxo.output.amount.find((a) => a.unit === unit)?.quantity ?? "0",
    );
    const breakdown = computeWaterfallBreakdown(
      datum.config,
      datum.seniorPaid,
      available,
    );

    const scriptCode = findValidatorCode("waterfall_split.spend");
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const parts: any[] = [
      mesh.spend.plutus({
        utxo: vaultUtxo,
        script: { code: scriptCode, version: "V3" },
        redeemer: { data: mesh.mConStr0([0n]) },
        label: "waterfallDistribute",
      }),
    ];

    if (breakdown.requiresContinuingOutput) {
      const nextDatum: WaterfallDatum = {
        config: datum.config,
        seniorPaid: breakdown.newSeniorPaid,
      };
      parts.push(
        mesh.output({
          address: vaultUtxo.output.address,
          value: buildValueForAsset(datum.config.asset, 0n, CONTINUING_MIN_ADA),
          datum: {
            type: "inline",
            data: waterfallDatumToPlutusData(nextDatum),
          },
          label: "continuingWaterfall",
        }),
      );
    }

    if (datum.config.protocolFee > 0n) {
      parts.push(
        mesh.output({
          address: datum.config.treasuryAddress,
          value: buildValueForAsset(datum.config.asset, datum.config.protocolFee),
          datum: {
            type: "inline",
            data: toByteArrayHex(datum.config.vaultId, mesh.stringToHex),
          },
          label: "protocolFee",
        }),
      );
    }

    const payouts = aggregatePayoutsByAddress(
      datum.config.seniorRecipient,
      breakdown.seniorFill,
      breakdown.juniorPayouts,
    );
    for (const p of payouts) {
      parts.push(
        mesh.output({
          address: p.address,
          value: buildValueForAsset(datum.config.asset, p.amount),
        }),
      );
    }

    const built = await builder.build(parts, { payer: connected.wallet });
    const res = await signAndSubmitBuiltTx(built, onStatus);
    return { ...res, breakdown };
  } catch (err) {
    onStatus({ stage: "error", message: formatWalletError(err) });
    throw err;
  }
}

export async function executeEscrowActionTx(
  connected: ConnectedCip30Wallet,
  action: "submit" | "approve" | "autoRelease" | "cancel" | "dispute",
  utxoRef: { txHash: string; outputIndex: number },
  inlineDatumHex: string,
  onStatus: (status: TxStatusUpdate) => void,
): Promise<{ txHash: string; explorerUrl: string }> {
  try {
    onStatus({ stage: "building", message: `Building Milestone ${action} transaction...` });
    const { mesh, provider, builder, escrowDatumToPlutusData } =
      await createMeshHelpers();
    const datum = await decodeEscrowFromInlineDatumHex(inlineDatumHex);
    const utxos = await provider.fetchAddressUTxOs(
      preprodJson.addresses.milestoneEscrowAddress,
    );
    const escrowUtxo = utxos.find(
      (u) =>
        u.input.txHash === utxoRef.txHash &&
        u.input.outputIndex === utxoRef.outputIndex,
    );
    if (!escrowUtxo) {
      throw new Error("Escrow UTxO no longer exists on Preprod.");
    }

    const scriptCode = findValidatorCode("milestone_escrow.spend");
    const alignedNowMs = Math.floor(Date.now() / 1000) * 1000;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const parts: any[] = [];

    if (action === "submit") {
      const proofHash = mesh.stringToHex(`deliverable-${Date.now()}`);
      const disputeDeadline = BigInt(alignedNowMs) + datum.disputeWindowMs;
      const nextDatum: EscrowDatum = {
        ...datum,
        state: { tag: "Submitted", proofHash, disputeDeadline },
      };
      parts.push(
        mesh.spend.plutus({
          utxo: escrowUtxo,
          script: { code: scriptCode, version: "V3" },
          redeemer: { data: mesh.mConStr0([proofHash, 0n]) },
          label: "escrowSubmit",
        }),
        mesh.output({
          address: escrowUtxo.output.address,
          value: buildValueForAsset(datum.asset, datum.amount),
          datum: {
            type: "inline",
            data: escrowDatumToPlutusData(nextDatum),
          },
          label: "escrowSubmitted",
        }),
        mesh.validity({ from: alignedNowMs, until: alignedNowMs + 300_000 }),
      );
      if (datum.agency.type === "key") {
        parts.push(mesh.guard.pubKey({ keyHash: datum.agency.hash }));
      }
    } else if (action === "dispute") {
      if (datum.state.tag !== "Submitted") {
        throw new Error("Milestone must be in Submitted state to raise a dispute.");
      }
      const nextDatum: EscrowDatum = {
        ...datum,
        state: { tag: "Disputed" },
      };
      parts.push(
        mesh.spend.plutus({
          utxo: escrowUtxo,
          script: { code: scriptCode, version: "V3" },
          redeemer: { data: mesh.mConStr3([0n]) },
          label: "escrowDispute",
        }),
        mesh.output({
          address: escrowUtxo.output.address,
          value: buildValueForAsset(datum.asset, datum.amount),
          datum: {
            type: "inline",
            data: escrowDatumToPlutusData(nextDatum),
          },
          label: "escrowDisputed",
        }),
        mesh.validity({ until: alignedNowMs }),
      );
      if (datum.client.type === "key") {
        parts.push(mesh.guard.pubKey({ keyHash: datum.client.hash }));
      }
    } else if (action === "cancel") {
      parts.push(
        mesh.spend.plutus({
          utxo: escrowUtxo,
          script: { code: scriptCode, version: "V3" },
          redeemer: { data: mesh.mConStr(5, []) },
          label: "escrowCancel",
        }),
        mesh.output({
          address: datum.clientAddress,
          value: buildValueForAsset(datum.asset, datum.amount),
        }),
      );
      if (datum.client.type === "key") {
        parts.push(mesh.guard.pubKey({ keyHash: datum.client.hash }));
      }
    } else {
      const isAuto = action === "autoRelease";
      const breakdown = computeWaterfallBreakdown(datum.waterfall, 0n, datum.amount);
      parts.push(
        mesh.spend.plutus({
          utxo: escrowUtxo,
          script: { code: scriptCode, version: "V3" },
          redeemer: { data: isAuto ? mesh.mConStr2([]) : mesh.mConStr1([]) },
          label: isAuto ? "escrowAutoRelease" : "escrowApprove",
        }),
      );
      if (datum.waterfall.protocolFee > 0n) {
        parts.push(
          mesh.output({
            address: datum.waterfall.treasuryAddress,
            value: buildValueForAsset(datum.asset, datum.waterfall.protocolFee),
            datum: {
              type: "inline",
              data: toByteArrayHex(datum.escrowId, mesh.stringToHex),
            },
            label: "escrowProtocolFee",
          }),
        );
      }
      const payouts = aggregatePayoutsByAddress(
        datum.waterfall.seniorRecipient,
        breakdown.seniorFill,
        breakdown.juniorPayouts,
      );
      for (const p of payouts) {
        parts.push(
          mesh.output({
            address: p.address,
            value: buildValueForAsset(datum.asset, p.amount),
          }),
        );
      }
      if (isAuto) {
        parts.push(
          mesh.validity({ from: alignedNowMs, until: alignedNowMs + 300_000 }),
        );
      } else if (datum.client.type === "key") {
        parts.push(mesh.guard.pubKey({ keyHash: datum.client.hash }));
      }
    }

    const built = await builder.build(parts, { payer: connected.wallet });
    return await signAndSubmitBuiltTx(built, onStatus);
  } catch (err) {
    onStatus({ stage: "error", message: formatWalletError(err) });
    throw err;
  }
}
