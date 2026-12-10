//// WaterfallSplit Validator
//// Composes `contracts_library/authorization` and `contracts_library/withdraw_zero`.
//// Enforces Priority Capital Waterfall: Bucket 1 (senior expense cap) -> Bucket 2 (junior bps split) + protocol fee.

use aiken/collection/list
use cardano/address.{Address, Credential, Script, VerificationKey}
use cardano/assets.{add, from_lovelace}
use cardano/certificate.{Certificate, RegisterCredential}
use cardano/transaction.{
  InlineDatum, NoDatum, Output, OutputReference, Transaction, find_input,
  placeholder,
}
use contracts_library/authorization
use contracts_library/withdraw_zero
use helpers.{mock_output_reference}
use spillway/types.{
  AdminWithdraw, AssetClass, Distribute, JuniorSplit, WaterfallConfig,
  WaterfallDatum, WaterfallRedeemer,
}
use spillway/waterfall_logic.{
  asset_quantity, count_inputs_at_credential, min_ada_lovelace,
  validate_settlement,
}

validator waterfall_split {
  spend(
    datum_opt: Option<WaterfallDatum>,
    redeemer: WaterfallRedeemer,
    own_ref: OutputReference,
    tx: Transaction,
  ) {
    expect Some(datum) = datum_opt
    expect Some(own_input) = find_input(tx.inputs, own_ref)
    // Require inline datum on the spent UTxO.
    expect InlineDatum(_) = own_input.output.datum

    let own_address = own_input.output.address
    // Prevent same-validator double satisfaction: only 1 WaterfallSplit input per tx.
    expect
      count_inputs_at_credential(tx.inputs, own_address.payment_credential) == 1

    when redeemer is {
      Distribute { .. } -> {
        let available = asset_quantity(own_input.output.value, datum.config.asset)
        let new_senior_paid =
          validate_settlement(
            datum.config,
            datum.senior_paid,
            available,
            datum.config.vault_id,
            tx.outputs,
          )

        if new_senior_paid < datum.config.senior_cap {
          // Partial Bucket 1 fill: must preserve continuing state in `tx.outputs`
          // with full address (payment + stake credential), updated `senior_paid`,
          // min-ADA, and no reference script.
          let expected_datum =
            WaterfallDatum { config: datum.config, senior_paid: new_senior_paid }
          let expected_datum_data: Data = expected_datum
          list.any(
            tx.outputs,
            fn(cont_out) {
              cont_out.address == own_address && cont_out.datum == InlineDatum(
                expected_datum_data,
              ) && cont_out.reference_script == None && assets.lovelace_of(
                cont_out.value,
              ) >= min_ada_lovelace
            },
          )
        } else {
          // Bucket 1 is full (and any Bucket 2 overflow was distributed).
          True
        }
      }

      AdminWithdraw ->
        authorization.is_authorized(
          datum.config.admin,
          tx.extra_signatories,
          tx.withdrawals,
        )
    }
  }

  /// Withdraw-0 entrypoint for compositional script invocation.
  withdraw(_redeemer: Data, _account: Credential, _tx: Transaction) {
    True
  }

  /// Composes `contracts_library/withdraw_zero` for stake credential registration.
  publish(_redeemer: Data, certificate: Certificate, _tx: Transaction) {
    withdraw_zero.accept_registration(certificate)
  }

  else(_) {
    fail
  }
}

// --------------------------------- TESTS --------------------------------------
// ------------------------------------------------------------------------------

const test_vault_id = "vault-spo-001"

const test_admin_vkh =
  #"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"

const test_smart_wallet_hash =
  #"bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb"

const test_stake_hash =
  #"cccccccccccccccccccccccccccccccccccccccccccccccccccccccc"

const senior_addr =
  Address {
    payment_credential: VerificationKey(
      #"11111111111111111111111111111111111111111111111111111111",
    ),
    stake_credential: None,
  }

const junior1_addr =
  Address {
    payment_credential: VerificationKey(
      #"22222222222222222222222222222222222222222222222222222222",
    ),
    stake_credential: None,
  }

const junior2_addr =
  Address {
    payment_credential: VerificationKey(
      #"33333333333333333333333333333333333333333333333333333333",
    ),
    stake_credential: None,
  }

const junior3_addr =
  Address {
    payment_credential: VerificationKey(
      #"44444444444444444444444444444444444444444444444444444444",
    ),
    stake_credential: None,
  }

const treasury_addr =
  Address {
    payment_credential: VerificationKey(
      #"99999999999999999999999999999999999999999999999999999999",
    ),
    stake_credential: None,
  }

const vault_script_addr =
  Address {
    payment_credential: Script(
      #"77777777777777777777777777777777777777777777777777777777",
    ),
    stake_credential: Some(address.Inline(Script(test_stake_hash))),
  }

fn ada_asset() -> AssetClass {
  AssetClass { policy_id: assets.ada_policy_id, asset_name: assets.ada_asset_name }
}

fn spo_config() -> WaterfallConfig {
  WaterfallConfig {
    vault_id: test_vault_id,
    admin: VerificationKey(test_admin_vkh),
    asset: ada_asset(),
    senior_recipient: senior_addr,
    senior_cap: 400_000_000,
    junior_splits: [
      JuniorSplit { recipient: junior1_addr, bps: 5_000 },
      JuniorSplit { recipient: junior2_addr, bps: 3_000 },
      JuniorSplit { recipient: junior3_addr, bps: 2_000 },
    ],
    protocol_fee: 3_000_000,
    treasury_address: treasury_addr,
  }
}

fn make_out(addr: Address, lovelace: Int) -> Output {
  Output {
    address: addr,
    value: from_lovelace(lovelace),
    datum: NoDatum,
    reference_script: None,
  }
}

fn make_tagged_fee_out(addr: Address, lovelace: Int, tag: ByteArray) -> Output {
  let tag_data: Data = tag
  Output {
    address: addr,
    value: from_lovelace(lovelace),
    datum: InlineDatum(tag_data),
    reference_script: None,
  }
}

test success_full_waterfall_ada() {
  let cfg = spo_config()
  let datum = WaterfallDatum { config: cfg, senior_paid: 0 }
  let datum_data: Data = datum
  let own_ref = mock_output_reference(0)
  let in_utxo =
    transaction.Input {
      output_reference: own_ref,
      output: Output {
        address: vault_script_addr,
        value: from_lovelace(2_000_000_000),
        datum: InlineDatum(datum_data),
        reference_script: None,
      },
    }
  // 2000 ADA - 3 ADA fee = 1997 ADA.
  // Bucket 1 = 400 ADA. Bucket 2 = 1597 ADA -> 798.5 / 479.1 / 319.4 ADA.
  let tx =
    Transaction {
      ..placeholder,
      inputs: [in_utxo],
      outputs: [
        make_tagged_fee_out(treasury_addr, 3_000_000, test_vault_id),
        make_out(senior_addr, 400_000_000),
        make_out(junior1_addr, 798_500_000),
        make_out(junior2_addr, 479_100_000),
        make_out(junior3_addr, 319_400_000),
      ],
    }
  waterfall_split.spend(Some(datum), Distribute { out_ix: 0 }, own_ref, tx)
}

test success_waterfall_dust_to_first_junior() {
  let cfg =
    WaterfallConfig {
      ..spo_config(),
      senior_cap: 0,
      protocol_fee: 0,
      junior_splits: [
        JuniorSplit { recipient: junior1_addr, bps: 3_333 },
        JuniorSplit { recipient: junior2_addr, bps: 3_333 },
        JuniorSplit { recipient: junior3_addr, bps: 3_334 },
      ],
    }
  let datum = WaterfallDatum { config: cfg, senior_paid: 0 }
  let datum_data: Data = datum
  let own_ref = mock_output_reference(0)
  let available = 100_000_003
  // 100_000_003 * 3333 / 10000 = 33_330_000 (x2)
  // 100_000_003 * 3334 / 10000 = 33_340_001
  // sum = 100_000_001 -> dust = 2 -> junior1 gets 33_330_002
  let tx =
    Transaction {
      ..placeholder,
      inputs: [
        transaction.Input {
          output_reference: own_ref,
          output: Output {
            address: vault_script_addr,
            value: from_lovelace(available),
            datum: InlineDatum(datum_data),
            reference_script: None,
          },
        },
      ],
      outputs: [
        make_out(junior1_addr, 33_330_002),
        make_out(junior2_addr, 33_330_000),
        make_out(junior3_addr, 33_340_001),
      ],
    }
  waterfall_split.spend(Some(datum), Distribute { out_ix: 0 }, own_ref, tx)
}

test success_waterfall_native_asset_usdcx() {
  let usdcx_policy = #"55555555555555555555555555555555555555555555555555555555"
  let usdcx_name = "USDCx"
  let cfg =
    WaterfallConfig {
      ..spo_config(),
      asset: AssetClass { policy_id: usdcx_policy, asset_name: usdcx_name },
      senior_cap: 1_000_000_000,
      protocol_fee: 5_000_000,
    }
  let datum = WaterfallDatum { config: cfg, senior_paid: 0 }
  let datum_data: Data = datum
  let own_ref = mock_output_reference(0)
  let in_val =
    from_lovelace(2_000_000) |> add(usdcx_policy, usdcx_name, 4_005_000_000)
  let fee_tag: Data = test_vault_id
  let tx =
    Transaction {
      ..placeholder,
      inputs: [
        transaction.Input {
          output_reference: own_ref,
          output: Output {
            address: vault_script_addr,
            value: in_val,
            datum: InlineDatum(datum_data),
            reference_script: None,
          },
        },
      ],
      outputs: [
        Output {
          address: treasury_addr,
          value: from_lovelace(2_000_000) |> add(usdcx_policy, usdcx_name, 5_000_000),
          datum: InlineDatum(fee_tag),
          reference_script: None,
        },
        Output {
          address: senior_addr,
          value: from_lovelace(2_000_000) |> add(usdcx_policy, usdcx_name, 1_000_000_000),
          datum: NoDatum,
          reference_script: None,
        },
        Output {
          address: junior1_addr,
          value: from_lovelace(2_000_000) |> add(usdcx_policy, usdcx_name, 1_500_000_000),
          datum: NoDatum,
          reference_script: None,
        },
        Output {
          address: junior2_addr,
          value: from_lovelace(2_000_000) |> add(usdcx_policy, usdcx_name, 900_000_000),
          datum: NoDatum,
          reference_script: None,
        },
        Output {
          address: junior3_addr,
          value: from_lovelace(2_000_000) |> add(usdcx_policy, usdcx_name, 600_000_000),
          datum: NoDatum,
          reference_script: None,
        },
      ],
    }
  waterfall_split.spend(Some(datum), Distribute { out_ix: 0 }, own_ref, tx)
}

test success_partial_bucket1_with_continuing_output() {
  let cfg = WaterfallConfig { ..spo_config(), senior_cap: 1_000_000_000 }
  let datum = WaterfallDatum { config: cfg, senior_paid: 0 }
  let datum_data: Data = datum
  let next_datum_data: Data =
    WaterfallDatum { config: cfg, senior_paid: 397_000_000 }
  let own_ref = mock_output_reference(0)
  let tx =
    Transaction {
      ..placeholder,
      inputs: [
        transaction.Input {
          output_reference: own_ref,
          output: Output {
            address: vault_script_addr,
            value: from_lovelace(400_000_000),
            datum: InlineDatum(datum_data),
            reference_script: None,
          },
        },
      ],
      outputs: [
        Output {
          address: vault_script_addr,
          value: from_lovelace(2_000_000),
          datum: InlineDatum(next_datum_data),
          reference_script: None,
        },
        make_tagged_fee_out(treasury_addr, 3_000_000, test_vault_id),
        make_out(senior_addr, 397_000_000),
      ],
    }
  waterfall_split.spend(Some(datum), Distribute { out_ix: 0 }, own_ref, tx)
}

test success_second_tranche_fills_bucket1_and_spills() {
  let cfg = WaterfallConfig { ..spo_config(), senior_cap: 1_000_000_000 }
  let datum = WaterfallDatum { config: cfg, senior_paid: 397_000_000 }
  let datum_data: Data = datum
  let own_ref = mock_output_reference(0)
  // 1000 ADA - 3 ADA fee = 997 ADA.
  // Remaining senior_cap = 603 ADA -> Bucket 2 = 394 ADA (197 / 118.2 / 78.8 ADA).
  let tx =
    Transaction {
      ..placeholder,
      inputs: [
        transaction.Input {
          output_reference: own_ref,
          output: Output {
            address: vault_script_addr,
            value: from_lovelace(1_000_000_000),
            datum: InlineDatum(datum_data),
            reference_script: None,
          },
        },
      ],
      outputs: [
        make_tagged_fee_out(treasury_addr, 3_000_000, test_vault_id),
        make_out(senior_addr, 603_000_000),
        make_out(junior1_addr, 197_000_000),
        make_out(junior2_addr, 118_200_000),
        make_out(junior3_addr, 78_800_000),
      ],
    }
  waterfall_split.spend(Some(datum), Distribute { out_ix: 0 }, own_ref, tx)
}

test success_admin_withdraw_via_smart_wallet_withdraw0() {
  let cfg =
    WaterfallConfig { ..spo_config(), admin: Script(test_smart_wallet_hash) }
  let datum = WaterfallDatum { config: cfg, senior_paid: 0 }
  let datum_data: Data = datum
  let own_ref = mock_output_reference(0)
  let tx =
    Transaction {
      ..placeholder,
      inputs: [
        transaction.Input {
          output_reference: own_ref,
          output: Output {
            address: vault_script_addr,
            value: from_lovelace(50_000_000),
            datum: InlineDatum(datum_data),
            reference_script: None,
          },
        },
      ],
      withdrawals: [Pair(Script(test_smart_wallet_hash), 0)],
    }
  waterfall_split.spend(Some(datum), AdminWithdraw, own_ref, tx)
}

test success_publish_register_credential() {
  let cert =
    RegisterCredential {
      credential: Script(test_smart_wallet_hash),
      deposit: Never,
    }
  waterfall_split.publish("", cert, placeholder)
}

test fail_underfunded_junior_payout() fail {
  let cfg = spo_config()
  let datum = WaterfallDatum { config: cfg, senior_paid: 0 }
  let datum_data: Data = datum
  let own_ref = mock_output_reference(0)
  let tx =
    Transaction {
      ..placeholder,
      inputs: [
        transaction.Input {
          output_reference: own_ref,
          output: Output {
            address: vault_script_addr,
            value: from_lovelace(2_000_000_000),
            datum: InlineDatum(datum_data),
            reference_script: None,
          },
        },
      ],
      outputs: [
        make_tagged_fee_out(treasury_addr, 3_000_000, test_vault_id),
        make_out(senior_addr, 400_000_000),
        make_out(junior1_addr, 798_499_999),
        make_out(junior2_addr, 479_100_000),
        make_out(junior3_addr, 319_400_000),
      ],
    }
  waterfall_split.spend(Some(datum), Distribute { out_ix: 0 }, own_ref, tx)
}

test fail_wrong_fee_recipient() fail {
  let cfg = spo_config()
  let datum = WaterfallDatum { config: cfg, senior_paid: 0 }
  let datum_data: Data = datum
  let own_ref = mock_output_reference(0)
  let tx =
    Transaction {
      ..placeholder,
      inputs: [
        transaction.Input {
          output_reference: own_ref,
          output: Output {
            address: vault_script_addr,
            value: from_lovelace(2_000_000_000),
            datum: InlineDatum(datum_data),
            reference_script: None,
          },
        },
      ],
      outputs: [
        make_tagged_fee_out(junior1_addr, 3_000_000, test_vault_id),
        make_out(senior_addr, 400_000_000),
        make_out(junior1_addr, 798_500_000),
        make_out(junior2_addr, 479_100_000),
        make_out(junior3_addr, 319_400_000),
      ],
    }
  waterfall_split.spend(Some(datum), Distribute { out_ix: 0 }, own_ref, tx)
}

test fail_missing_fee_tag() fail {
  let cfg = spo_config()
  let datum = WaterfallDatum { config: cfg, senior_paid: 0 }
  let datum_data: Data = datum
  let own_ref = mock_output_reference(0)
  let tx =
    Transaction {
      ..placeholder,
      inputs: [
        transaction.Input {
          output_reference: own_ref,
          output: Output {
            address: vault_script_addr,
            value: from_lovelace(2_000_000_000),
            datum: InlineDatum(datum_data),
            reference_script: None,
          },
        },
      ],
      outputs: [
        make_out(treasury_addr, 3_000_000),
        make_out(senior_addr, 400_000_000),
        make_out(junior1_addr, 798_500_000),
        make_out(junior2_addr, 479_100_000),
        make_out(junior3_addr, 319_400_000),
      ],
    }
  waterfall_split.spend(Some(datum), Distribute { out_ix: 0 }, own_ref, tx)
}

test fail_bps_sum_not_10000() fail {
  let cfg =
    WaterfallConfig {
      ..spo_config(),
      junior_splits: [
        JuniorSplit { recipient: junior1_addr, bps: 5_000 },
        JuniorSplit { recipient: junior2_addr, bps: 4_999 },
      ],
    }
  let datum = WaterfallDatum { config: cfg, senior_paid: 0 }
  let datum_data: Data = datum
  let own_ref = mock_output_reference(0)
  let tx =
    Transaction {
      ..placeholder,
      inputs: [
        transaction.Input {
          output_reference: own_ref,
          output: Output {
            address: vault_script_addr,
            value: from_lovelace(2_000_000_000),
            datum: InlineDatum(datum_data),
            reference_script: None,
          },
        },
      ],
      outputs: [
        make_tagged_fee_out(treasury_addr, 3_000_000, test_vault_id),
        make_out(senior_addr, 400_000_000),
        make_out(junior1_addr, 798_500_000),
        make_out(junior2_addr, 798_500_000),
      ],
    }
  waterfall_split.spend(Some(datum), Distribute { out_ix: 0 }, own_ref, tx)
}

test fail_partial_fill_missing_min_ada() fail {
  let cfg = WaterfallConfig { ..spo_config(), senior_cap: 1_000_000_000 }
  let datum = WaterfallDatum { config: cfg, senior_paid: 0 }
  let datum_data: Data = datum
  let next_datum_data: Data =
    WaterfallDatum { config: cfg, senior_paid: 397_000_000 }
  let own_ref = mock_output_reference(0)
  let tx =
    Transaction {
      ..placeholder,
      inputs: [
        transaction.Input {
          output_reference: own_ref,
          output: Output {
            address: vault_script_addr,
            value: from_lovelace(400_000_000),
            datum: InlineDatum(datum_data),
            reference_script: None,
          },
        },
      ],
      outputs: [
        Output {
          address: vault_script_addr,
          value: from_lovelace(1_000_000),
          datum: InlineDatum(next_datum_data),
          reference_script: None,
        },
        make_tagged_fee_out(treasury_addr, 3_000_000, test_vault_id),
        make_out(senior_addr, 397_000_000),
      ],
    }
  waterfall_split.spend(Some(datum), Distribute { out_ix: 0 }, own_ref, tx)
}

test fail_partial_fill_wrong_stake_credential() fail {
  let cfg = WaterfallConfig { ..spo_config(), senior_cap: 1_000_000_000 }
  let datum = WaterfallDatum { config: cfg, senior_paid: 0 }
  let datum_data: Data = datum
  let next_datum_data: Data =
    WaterfallDatum { config: cfg, senior_paid: 397_000_000 }
  let own_ref = mock_output_reference(0)
  let hijacked_addr = Address { ..vault_script_addr, stake_credential: None }
  let tx =
    Transaction {
      ..placeholder,
      inputs: [
        transaction.Input {
          output_reference: own_ref,
          output: Output {
            address: vault_script_addr,
            value: from_lovelace(400_000_000),
            datum: InlineDatum(datum_data),
            reference_script: None,
          },
        },
      ],
      outputs: [
        Output {
          address: hijacked_addr,
          value: from_lovelace(2_000_000),
          datum: InlineDatum(next_datum_data),
          reference_script: None,
        },
        make_tagged_fee_out(treasury_addr, 3_000_000, test_vault_id),
        make_out(senior_addr, 397_000_000),
      ],
    }
  waterfall_split.spend(Some(datum), Distribute { out_ix: 0 }, own_ref, tx)
}

test fail_double_satisfaction_two_waterfall_inputs() fail {
  let cfg = spo_config()
  let datum = WaterfallDatum { config: cfg, senior_paid: 0 }
  let datum_data: Data = datum
  let ref0 = mock_output_reference(0)
  let ref1 = mock_output_reference(1)
  let tx =
    Transaction {
      ..placeholder,
      inputs: [
        transaction.Input {
          output_reference: ref0,
          output: Output {
            address: vault_script_addr,
            value: from_lovelace(2_000_000_000),
            datum: InlineDatum(datum_data),
            reference_script: None,
          },
        },
        transaction.Input {
          output_reference: ref1,
          output: Output {
            address: vault_script_addr,
            value: from_lovelace(2_000_000_000),
            datum: InlineDatum(datum_data),
            reference_script: None,
          },
        },
      ],
      outputs: [
        make_tagged_fee_out(treasury_addr, 3_000_000, test_vault_id),
        make_out(senior_addr, 400_000_000),
        make_out(junior1_addr, 798_500_000),
        make_out(junior2_addr, 479_100_000),
        make_out(junior3_addr, 319_400_000),
      ],
    }
  waterfall_split.spend(Some(datum), Distribute { out_ix: 0 }, ref0, tx)
}
