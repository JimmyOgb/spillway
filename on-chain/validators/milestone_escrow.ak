//// MilestoneEscrow Validator
//// 4-state Optimistic Milestone Escrow (Funded -> Submitted -> Disputed / Released)
//// that atomically settles released funds through `waterfall_logic` in the same tx.

use aiken/collection/list
use aiken/interval.{Finite, entirely_after, entirely_before, is_entirely_after, is_entirely_before}
use cardano/address.{Address, Script, VerificationKey}
use cardano/assets.{from_lovelace}
use cardano/transaction.{
  InlineDatum, NoDatum, Output, OutputReference, Transaction, find_input,
  placeholder,
}
use contracts_library/authorization
use helpers.{mock_output_reference}
use spillway/types.{
  Approve, AssetClass, AutoRelease, CancelFunded, Disputed, EscrowDatum,
  EscrowRedeemer, EscrowState, Funded, JuniorSplit, RaiseDispute,
  ResolveDispute, SubmitDeliverable, Submitted, WaterfallConfig,
}
use spillway/waterfall_logic.{
  asset_quantity, count_inputs_at_credential, min_ada_lovelace,
  validate_settlement,
}

fn verify_continuing_escrow(
  cont_out: Output,
  own_address,
  expected_datum: EscrowDatum,
  asset,
  amount: Int,
) -> Bool {
  let expected_datum_data: Data = expected_datum
  cont_out.address == own_address && cont_out.datum == InlineDatum(
    expected_datum_data,
  ) && cont_out.reference_script == None && assets.lovelace_of(cont_out.value) >= min_ada_lovelace && asset_quantity(
    cont_out.value,
    asset,
  ) >= amount
}

fn verify_client_refund(
  outputs: List<Output>,
  client_address,
  asset,
  amount: Int,
) -> Bool {
  let total_refunded =
    list.foldl(
      outputs,
      0,
      fn(o, acc) {
        if o.address == client_address {
          acc + asset_quantity(o.value, asset)
        } else {
          acc
        }
      },
    )
  total_refunded >= amount
}

validator milestone_escrow {
  spend(
    datum_opt: Option<EscrowDatum>,
    redeemer: EscrowRedeemer,
    own_ref: OutputReference,
    tx: Transaction,
  ) {
    expect Some(datum) = datum_opt
    expect Some(own_input) = find_input(tx.inputs, own_ref)
    expect InlineDatum(_) = own_input.output.datum

    let own_address = own_input.output.address
    // Prevent same-validator double satisfaction: only 1 MilestoneEscrow input per tx.
    expect
      count_inputs_at_credential(tx.inputs, own_address.payment_credential) == 1

    // Basic datum & funding sanity checks.
    expect datum.amount > 0
    expect datum.dispute_window_ms > 0
    expect datum.client_address.payment_credential == datum.client
    expect
      asset_quantity(own_input.output.value, datum.asset) >= datum.amount

    when redeemer is {
      SubmitDeliverable { proof_hash, .. } -> {
        expect Funded = datum.state
        expect
          authorization.is_authorized(
            datum.agency,
            tx.extra_signatories,
            tx.withdrawals,
          )
        expect Finite(now) = tx.validity_range.lower_bound.bound_type
        let next_datum =
          EscrowDatum {
            ..datum,
            state: Submitted {
              proof_hash,
              dispute_deadline: now + datum.dispute_window_ms,
            },
          }
        list.any(
          tx.outputs,
          fn(cont_out) {
            verify_continuing_escrow(
              cont_out,
              own_address,
              next_datum,
              datum.asset,
              datum.amount,
            )
          },
        )
      }

      Approve -> {
        expect Submitted { .. } = datum.state
        expect
          authorization.is_authorized(
            datum.client,
            tx.extra_signatories,
            tx.withdrawals,
          )
        expect datum.waterfall.asset == datum.asset
        validate_settlement(
          datum.waterfall,
          0,
          datum.amount,
          datum.escrow_id,
          tx.outputs,
        ) >= 0
      }

      AutoRelease -> {
        expect Submitted { proof_hash: _, dispute_deadline } = datum.state
        // Permissionless release ONLY strictly after dispute_deadline.
        expect is_entirely_after(tx.validity_range, dispute_deadline)
        expect datum.waterfall.asset == datum.asset
        validate_settlement(
          datum.waterfall,
          0,
          datum.amount,
          datum.escrow_id,
          tx.outputs,
        ) >= 0
      }

      RaiseDispute { .. } -> {
        expect Submitted { proof_hash: _, dispute_deadline } = datum.state
        expect
          authorization.is_authorized(
            datum.client,
            tx.extra_signatories,
            tx.withdrawals,
          )
        // Must raise dispute strictly before dispute_deadline.
        expect is_entirely_before(tx.validity_range, dispute_deadline)
        let next_datum = EscrowDatum { ..datum, state: Disputed }
        list.any(
          tx.outputs,
          fn(cont_out) {
            verify_continuing_escrow(
              cont_out,
              own_address,
              next_datum,
              datum.asset,
              datum.amount,
            )
          },
        )
      }

      ResolveDispute { release_to_agency } -> {
        expect Disputed = datum.state
        expect
          authorization.is_authorized(
            datum.arbiter,
            tx.extra_signatories,
            tx.withdrawals,
          )
        if release_to_agency {
          expect datum.waterfall.asset == datum.asset
          validate_settlement(
            datum.waterfall,
            0,
            datum.amount,
            datum.escrow_id,
            tx.outputs,
          ) >= 0
        } else {
          verify_client_refund(
            tx.outputs,
            datum.client_address,
            datum.asset,
            datum.amount,
          )
        }
      }

      CancelFunded -> {
        expect Funded = datum.state
        expect
          authorization.is_authorized(
            datum.client,
            tx.extra_signatories,
            tx.withdrawals,
          )
        verify_client_refund(
          tx.outputs,
          datum.client_address,
          datum.asset,
          datum.amount,
        )
      }
    }
  }

  else(_) {
    fail
  }
}

// --------------------------------- TESTS --------------------------------------
// ------------------------------------------------------------------------------

const test_escrow_id = "escrow-agency-001"

const client_vkh =
  #"11111111111111111111111111111111111111111111111111111111"

const agency_smart_wallet =
  #"22222222222222222222222222222222222222222222222222222222"

const arbiter_smart_wallet =
  #"33333333333333333333333333333333333333333333333333333333"

const attacker_vkh =
  #"44444444444444444444444444444444444444444444444444444444"

const client_addr =
  Address { payment_credential: VerificationKey(client_vkh), stake_credential: None }

const escrow_script_addr =
  Address {
    payment_credential: Script(
      #"88888888888888888888888888888888888888888888888888888888",
    ),
    stake_credential: None,
  }

const expense_addr =
  Address {
    payment_credential: VerificationKey(
      #"55555555555555555555555555555555555555555555555555555555",
    ),
    stake_credential: None,
  }

const lead_addr =
  Address {
    payment_credential: VerificationKey(
      #"66666666666666666666666666666666666666666666666666666666",
    ),
    stake_credential: None,
  }

const dev_addr =
  Address {
    payment_credential: VerificationKey(
      #"77777777777777777777777777777777777777777777777777777777",
    ),
    stake_credential: None,
  }

const agency_treasury_addr =
  Address {
    payment_credential: Script(agency_smart_wallet),
    stake_credential: None,
  }

const protocol_treasury_addr =
  Address {
    payment_credential: VerificationKey(
      #"99999999999999999999999999999999999999999999999999999999",
    ),
    stake_credential: None,
  }

fn ada_asset() -> AssetClass {
  AssetClass { policy_id: assets.ada_policy_id, asset_name: assets.ada_asset_name }
}

fn agency_waterfall() -> WaterfallConfig {
  WaterfallConfig {
    vault_id: "agency-wf-001",
    admin: Script(agency_smart_wallet),
    asset: ada_asset(),
    senior_recipient: expense_addr,
    senior_cap: 1_000_000_000,
    junior_splits: [
      JuniorSplit { recipient: lead_addr, bps: 5_000 },
      JuniorSplit { recipient: dev_addr, bps: 3_000 },
      JuniorSplit { recipient: agency_treasury_addr, bps: 2_000 },
    ],
    protocol_fee: 5_000_000,
    treasury_address: protocol_treasury_addr,
  }
}

fn base_escrow_datum(state: EscrowState) -> EscrowDatum {
  EscrowDatum {
    escrow_id: test_escrow_id,
    client: VerificationKey(client_vkh),
    client_address: client_addr,
    agency: Script(agency_smart_wallet),
    arbiter: Script(arbiter_smart_wallet),
    asset: ada_asset(),
    amount: 4_005_000_000,
    dispute_window_ms: 60_000,
    waterfall: agency_waterfall(),
    state,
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

fn valid_settlement_outputs() -> List<Output> {
  // 4,005 ADA - 5 ADA fee = 4,000 ADA.
  // Bucket 1 = 1,000 ADA -> expense_addr.
  // Bucket 2 = 3,000 ADA -> 1,500 ADA lead, 900 ADA dev, 600 ADA agency_treasury.
  [
    make_tagged_fee_out(protocol_treasury_addr, 5_000_000, test_escrow_id),
    make_out(expense_addr, 1_000_000_000),
    make_out(lead_addr, 1_500_000_000),
    make_out(dev_addr, 900_000_000),
    make_out(agency_treasury_addr, 600_000_000),
  ]
}

test success_submit_deliverable_via_smart_wallet() {
  let datum = base_escrow_datum(Funded)
  let datum_data: Data = datum
  let next_datum_data: Data =
    base_escrow_datum(
      Submitted { proof_hash: "ipfs://bafybeigproof", dispute_deadline: 1_060_000 },
    )
  let own_ref = mock_output_reference(0)
  let tx =
    Transaction {
      ..placeholder,
      inputs: [
        transaction.Input {
          output_reference: own_ref,
          output: Output {
            address: escrow_script_addr,
            value: from_lovelace(4_005_000_000),
            datum: InlineDatum(datum_data),
            reference_script: None,
          },
        },
      ],
      outputs: [
        Output {
          address: escrow_script_addr,
          value: from_lovelace(4_005_000_000),
          datum: InlineDatum(next_datum_data),
          reference_script: None,
        },
      ],
      validity_range: entirely_after(1_000_000),
      withdrawals: [Pair(Script(agency_smart_wallet), 0)],
    }
  milestone_escrow.spend(
    Some(datum),
    SubmitDeliverable { proof_hash: "ipfs://bafybeigproof", out_ix: 0 },
    own_ref,
    tx,
  )
}

test success_client_approve_atomic_waterfall() {
  let datum =
    base_escrow_datum(
      Submitted { proof_hash: "ipfs://bafybeigproof", dispute_deadline: 1_060_000 },
    )
  let datum_data: Data = datum
  let own_ref = mock_output_reference(0)
  let tx =
    Transaction {
      ..placeholder,
      inputs: [
        transaction.Input {
          output_reference: own_ref,
          output: Output {
            address: escrow_script_addr,
            value: from_lovelace(4_005_000_000),
            datum: InlineDatum(datum_data),
            reference_script: None,
          },
        },
      ],
      outputs: valid_settlement_outputs(),
      extra_signatories: [client_vkh],
    }
  milestone_escrow.spend(Some(datum), Approve, own_ref, tx)
}

test success_permissionless_auto_release_after_deadline() {
  let datum =
    base_escrow_datum(
      Submitted { proof_hash: "ipfs://bafybeigproof", dispute_deadline: 1_060_000 },
    )
  let datum_data: Data = datum
  let own_ref = mock_output_reference(0)
  let tx =
    Transaction {
      ..placeholder,
      inputs: [
        transaction.Input {
          output_reference: own_ref,
          output: Output {
            address: escrow_script_addr,
            value: from_lovelace(4_005_000_000),
            datum: InlineDatum(datum_data),
            reference_script: None,
          },
        },
      ],
      outputs: valid_settlement_outputs(),
      validity_range: entirely_after(1_060_000),
    }
  milestone_escrow.spend(Some(datum), AutoRelease, own_ref, tx)
}

test success_raise_and_resolve_dispute_release() {
  let submitted =
    base_escrow_datum(
      Submitted { proof_hash: "ipfs://bafybeigproof", dispute_deadline: 1_060_000 },
    )
  let submitted_data: Data = submitted
  let disputed = base_escrow_datum(Disputed)
  let disputed_data: Data = disputed
  let own_ref = mock_output_reference(0)

  let raise_tx =
    Transaction {
      ..placeholder,
      inputs: [
        transaction.Input {
          output_reference: own_ref,
          output: Output {
            address: escrow_script_addr,
            value: from_lovelace(4_005_000_000),
            datum: InlineDatum(submitted_data),
            reference_script: None,
          },
        },
      ],
      outputs: [
        Output {
          address: escrow_script_addr,
          value: from_lovelace(4_005_000_000),
          datum: InlineDatum(disputed_data),
          reference_script: None,
        },
      ],
      validity_range: entirely_before(1_050_000),
      extra_signatories: [client_vkh],
    }

  let resolve_tx =
    Transaction {
      ..placeholder,
      inputs: [
        transaction.Input {
          output_reference: own_ref,
          output: Output {
            address: escrow_script_addr,
            value: from_lovelace(4_005_000_000),
            datum: InlineDatum(disputed_data),
            reference_script: None,
          },
        },
      ],
      outputs: valid_settlement_outputs(),
      withdrawals: [Pair(Script(arbiter_smart_wallet), 0)],
    }

  milestone_escrow.spend(Some(submitted), RaiseDispute { out_ix: 0 }, own_ref, raise_tx) && milestone_escrow.spend(
    Some(disputed),
    ResolveDispute { release_to_agency: True },
    own_ref,
    resolve_tx,
  )
}

test success_resolve_dispute_refund_client() {
  let disputed = base_escrow_datum(Disputed)
  let disputed_data: Data = disputed
  let own_ref = mock_output_reference(0)
  let tx =
    Transaction {
      ..placeholder,
      inputs: [
        transaction.Input {
          output_reference: own_ref,
          output: Output {
            address: escrow_script_addr,
            value: from_lovelace(4_005_000_000),
            datum: InlineDatum(disputed_data),
            reference_script: None,
          },
        },
      ],
      outputs: [make_out(client_addr, 4_005_000_000)],
      withdrawals: [Pair(Script(arbiter_smart_wallet), 0)],
    }
  milestone_escrow.spend(
    Some(disputed),
    ResolveDispute { release_to_agency: False },
    own_ref,
    tx,
  )
}

test success_cancel_funded() {
  let funded = base_escrow_datum(Funded)
  let funded_data: Data = funded
  let own_ref = mock_output_reference(0)
  let tx =
    Transaction {
      ..placeholder,
      inputs: [
        transaction.Input {
          output_reference: own_ref,
          output: Output {
            address: escrow_script_addr,
            value: from_lovelace(4_005_000_000),
            datum: InlineDatum(funded_data),
            reference_script: None,
          },
        },
      ],
      outputs: [make_out(client_addr, 4_005_000_000)],
      extra_signatories: [client_vkh],
    }
  milestone_escrow.spend(Some(funded), CancelFunded, own_ref, tx)
}

test fail_premature_auto_release_before_deadline() fail {
  let datum =
    base_escrow_datum(
      Submitted { proof_hash: "ipfs://bafybeigproof", dispute_deadline: 1_060_000 },
    )
  let datum_data: Data = datum
  let own_ref = mock_output_reference(0)
  let tx =
    Transaction {
      ..placeholder,
      inputs: [
        transaction.Input {
          output_reference: own_ref,
          output: Output {
            address: escrow_script_addr,
            value: from_lovelace(4_005_000_000),
            datum: InlineDatum(datum_data),
            reference_script: None,
          },
        },
      ],
      outputs: valid_settlement_outputs(),
      validity_range: entirely_after(1_059_999),
    }
  milestone_escrow.spend(Some(datum), AutoRelease, own_ref, tx)
}

test fail_unauthorized_dispute_resolution() fail {
  let disputed = base_escrow_datum(Disputed)
  let disputed_data: Data = disputed
  let own_ref = mock_output_reference(0)
  let tx =
    Transaction {
      ..placeholder,
      inputs: [
        transaction.Input {
          output_reference: own_ref,
          output: Output {
            address: escrow_script_addr,
            value: from_lovelace(4_005_000_000),
            datum: InlineDatum(disputed_data),
            reference_script: None,
          },
        },
      ],
      outputs: valid_settlement_outputs(),
      extra_signatories: [attacker_vkh],
    }
  milestone_escrow.spend(
    Some(disputed),
    ResolveDispute { release_to_agency: True },
    own_ref,
    tx,
  )
}

test fail_raise_dispute_after_deadline() fail {
  let submitted =
    base_escrow_datum(
      Submitted { proof_hash: "ipfs://bafybeigproof", dispute_deadline: 1_060_000 },
    )
  let submitted_data: Data = submitted
  let disputed_data: Data = base_escrow_datum(Disputed)
  let own_ref = mock_output_reference(0)
  let tx =
    Transaction {
      ..placeholder,
      inputs: [
        transaction.Input {
          output_reference: own_ref,
          output: Output {
            address: escrow_script_addr,
            value: from_lovelace(4_005_000_000),
            datum: InlineDatum(submitted_data),
            reference_script: None,
          },
        },
      ],
      outputs: [
        Output {
          address: escrow_script_addr,
          value: from_lovelace(4_005_000_000),
          datum: InlineDatum(disputed_data),
          reference_script: None,
        },
      ],
      validity_range: entirely_after(1_060_001),
      extra_signatories: [client_vkh],
    }
  milestone_escrow.spend(Some(submitted), RaiseDispute { out_ix: 0 }, own_ref, tx)
}

test fail_underfunded_escrow_input() fail {
  let datum =
    base_escrow_datum(
      Submitted { proof_hash: "ipfs://bafybeigproof", dispute_deadline: 1_060_000 },
    )
  let datum_data: Data = datum
  let own_ref = mock_output_reference(0)
  let tx =
    Transaction {
      ..placeholder,
      inputs: [
        transaction.Input {
          output_reference: own_ref,
          output: Output {
            address: escrow_script_addr,
            value: from_lovelace(4_000_000_000),
            datum: InlineDatum(datum_data),
            reference_script: None,
          },
        },
      ],
      outputs: valid_settlement_outputs(),
      extra_signatories: [client_vkh],
    }
  milestone_escrow.spend(Some(datum), Approve, own_ref, tx)
}

test fail_double_satisfaction_two_escrow_inputs() fail {
  let datum =
    base_escrow_datum(
      Submitted { proof_hash: "ipfs://bafybeigproof", dispute_deadline: 1_060_000 },
    )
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
            address: escrow_script_addr,
            value: from_lovelace(4_005_000_000),
            datum: InlineDatum(datum_data),
            reference_script: None,
          },
        },
        transaction.Input {
          output_reference: ref1,
          output: Output {
            address: escrow_script_addr,
            value: from_lovelace(4_005_000_000),
            datum: InlineDatum(datum_data),
            reference_script: None,
          },
        },
      ],
      outputs: valid_settlement_outputs(),
      extra_signatories: [client_vkh],
    }
  milestone_escrow.spend(Some(datum), Approve, ref0, tx)
}

test fail_approve_with_wrong_waterfall_payout() fail {
  let datum =
    base_escrow_datum(
      Submitted { proof_hash: "ipfs://bafybeigproof", dispute_deadline: 1_060_000 },
    )
  let datum_data: Data = datum
  let own_ref = mock_output_reference(0)
  // Skips Bucket 1 (sends 0 to expense_addr)
  let bad_outputs =
    [
      make_tagged_fee_out(protocol_treasury_addr, 5_000_000, test_escrow_id),
      make_out(lead_addr, 2_000_000_000),
      make_out(dev_addr, 1_200_000_000),
      make_out(agency_treasury_addr, 800_000_000),
    ]
  let tx =
    Transaction {
      ..placeholder,
      inputs: [
        transaction.Input {
          output_reference: own_ref,
          output: Output {
            address: escrow_script_addr,
            value: from_lovelace(4_005_000_000),
            datum: InlineDatum(datum_data),
            reference_script: None,
          },
        },
      ],
      outputs: bad_outputs,
      extra_signatories: [client_vkh],
    }
  milestone_escrow.spend(Some(datum), Approve, own_ref, tx)
}
