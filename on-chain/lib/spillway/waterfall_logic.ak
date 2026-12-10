//// Shared validation logic for Spillway Priority Capital Waterfall settlement.
//// Used by both `waterfall_split` and `milestone_escrow` (for atomic settlement).

use aiken/collection/list
use cardano/address.{Address, Credential}
use cardano/assets.{Assets}
use cardano/transaction.{InlineDatum, Input, Output}
use spillway/types.{AssetClass, JuniorSplit, WaterfallConfig}

pub const min_ada_lovelace: Int = 2_000_000

pub const total_bps: Int = 10_000

pub fn asset_quantity(val: Assets, asset: AssetClass) -> Int {
  assets.quantity_of(val, asset.policy_id, asset.asset_name)
}

pub fn count_inputs_at_credential(
  inputs: List<Input>,
  payment_cred: Credential,
) -> Int {
  list.count(
    inputs,
    fn(input) { input.output.address.payment_credential == payment_cred },
  )
}

pub fn validate_config(config: WaterfallConfig) -> Bool {
  let split_count = list.length(config.junior_splits)
  let positive_bps =
    list.all(config.junior_splits, fn(split) { split.bps > 0 })
  let bps_sum =
    list.foldl(config.junior_splits, 0, fn(split, acc) { acc + split.bps })
  config.senior_cap >= 0 && config.protocol_fee >= 0 && split_count >= 1 && split_count <= 5 && positive_bps && bps_sum == total_bps
}

fn add_payout(
  acc: Pairs<Address, Int>,
  addr: Address,
  amount: Int,
) -> Pairs<Address, Int> {
  if amount <= 0 {
    acc
  } else {
    when acc is {
      [] -> [Pair(addr, amount)]
      [Pair(k, v), ..rest] ->
        if k == addr {
          [Pair(k, v + amount), ..rest]
        } else {
          [Pair(k, v), ..add_payout(rest, addr, amount)]
        }
    }
  }
}

fn sum_untagged_outputs(
  outputs: List<Output>,
  addr: Address,
  asset: AssetClass,
  fee_tag: Data,
) -> Int {
  list.foldl(
    outputs,
    0,
    fn(o, acc) {
      if o.address == addr && o.datum != InlineDatum(fee_tag) {
        acc + asset_quantity(o.value, asset)
      } else {
        acc
      }
    },
  )
}

fn sum_tagged_outputs(
  outputs: List<Output>,
  addr: Address,
  asset: AssetClass,
  fee_tag: Data,
) -> Int {
  list.foldl(
    outputs,
    0,
    fn(o, acc) {
      if o.address == addr && o.datum == InlineDatum(fee_tag) {
        acc + asset_quantity(o.value, asset)
      } else {
        acc
      }
    },
  )
}

/// Validates Bucket 1 -> Bucket 2 + Protocol Fee payouts in `outputs`.
/// Returns `new_senior_paid` on success, or fails if any invariant is violated.
pub fn validate_settlement(
  config: WaterfallConfig,
  senior_paid: Int,
  available: Int,
  fee_tag: ByteArray,
  outputs: List<Output>,
) -> Int {
  expect validate_config(config)
  expect senior_paid >= 0 && senior_paid <= config.senior_cap
  expect available > config.protocol_fee

  let net = available - config.protocol_fee
  let senior_remaining = config.senior_cap - senior_paid
  let (senior_fill, bucket2_pool) =
    if net <= senior_remaining {
      (net, 0)
    } else {
      (senior_remaining, net - senior_remaining)
    }

  let base_payouts = add_payout([], config.senior_recipient, senior_fill)

  let all_payouts =
    if bucket2_pool > 0 {
      let raw_shares =
        list.map(
          config.junior_splits,
          fn(split) { bucket2_pool * split.bps / total_bps },
        )
      let total_shares =
        list.foldl(raw_shares, 0, fn(s, acc) { acc + s })
      let dust = bucket2_pool - total_shares

      let indexed_splits =
        list.indexed_map(
          config.junior_splits,
          fn(idx, split) {
            let base_share = bucket2_pool * split.bps / total_bps
            let payout =
              if idx == 0 {
                base_share + dust
              } else {
                base_share
              }
            (split.recipient, payout)
          },
        )
      list.foldl(
        indexed_splits,
        base_payouts,
        fn(entry, acc) {
          let (recipient, payout) = entry
          add_payout(acc, recipient, payout)
        },
      )
    } else {
      base_payouts
    }

  let fee_tag_data: Data = fee_tag
  let fee_ok =
    if config.protocol_fee > 0 {
      sum_tagged_outputs(
        outputs,
        config.treasury_address,
        config.asset,
        fee_tag_data,
      ) >= config.protocol_fee
    } else {
      True
    }

  let payouts_ok =
    list.all(
      all_payouts,
      fn(entry) {
        let Pair(addr, required) = entry
        sum_untagged_outputs(outputs, addr, config.asset, fee_tag_data) >= required
      },
    )

  expect fee_ok && payouts_ok
  senior_paid + senior_fill
}
