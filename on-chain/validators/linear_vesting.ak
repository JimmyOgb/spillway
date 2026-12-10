//// LinearVesting Validator
//// Thin wrapper over `contracts_library/vesting/linear` for optional linear
//// streaming schedules feeding unlocked tranches into Spillway.

use cardano/transaction.{OutputReference, Transaction, find_input}
use contracts_library/vesting/linear.{validate_cancel, validate_claim}
use contracts_library/vesting/types.{Cancel, Claim, VestingDatum, VestingRedeemer}

validator linear_vesting {
  spend(
    datum_opt: Option<VestingDatum>,
    redeemer: VestingRedeemer,
    own_ref: OutputReference,
    tx: Transaction,
  ) {
    expect Some(datum) = datum_opt
    expect Some(own_input) = find_input(tx.inputs, own_ref)
    when redeemer is {
      Claim -> validate_claim(datum, own_input.output, tx)
      Cancel -> validate_cancel(datum, tx)
    }
  }

  else(_) {
    fail
  }
}
