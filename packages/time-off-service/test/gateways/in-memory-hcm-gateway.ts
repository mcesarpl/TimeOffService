import { randomUUID } from 'node:crypto'
import {
  HcmGateway,
  type HcmBalanceLookupResult,
  type HcmDebitParams,
  type HcmDebitResult,
  type HcmTransactionStatusResult,
} from '../../src/domain/time-off/application/gateways/hcm-gateway.js'

/**
 * Test double for HcmGateway. Unlike the real hcm-mock service, this is the
 * place where unit tests inject "unpredictable" scenarios (timeouts,
 * ambiguous responses, balance drifting mid-flow) deterministically, via
 * `forceNextBalanceOutcome`/`forceNextDebitOutcome` — see TRD.md section 8.4.
 */
export class InMemoryHcmGateway extends HcmGateway {
  private balances = new Map<string, number>()
  private transactions = new Map<
    string,
    { transactionId: string; balanceAfter: number }
  >()

  private nextBalanceOutcome: HcmBalanceLookupResult | null = null
  private nextDebitOutcome: HcmDebitResult | null = null

  private key(employeeId: string, locationId: string) {
    return `${employeeId}:${locationId}`
  }

  seedBalance(employeeId: string, locationId: string, balance: number) {
    this.balances.set(this.key(employeeId, locationId), balance)
  }

  applyBonus(employeeId: string, locationId: string, days: number) {
    const key = this.key(employeeId, locationId)
    const current = this.balances.get(key) ?? 0
    this.balances.set(key, current + days)
  }

  forceNextBalanceOutcome(outcome: HcmBalanceLookupResult) {
    this.nextBalanceOutcome = outcome
  }

  forceNextDebitOutcome(outcome: HcmDebitResult) {
    this.nextDebitOutcome = outcome
  }

  async getBalance(
    employeeId: string,
    locationId: string,
  ): Promise<HcmBalanceLookupResult> {
    if (this.nextBalanceOutcome) {
      const outcome = this.nextBalanceOutcome
      this.nextBalanceOutcome = null
      return outcome
    }

    const key = this.key(employeeId, locationId)

    if (!this.balances.has(key)) {
      return { outcome: 'INVALID_DIMENSIONS' }
    }

    return {
      outcome: 'FOUND',
      balance: this.balances.get(key)!,
      asOf: new Date(),
    }
  }

  async debit(params: HcmDebitParams): Promise<HcmDebitResult> {
    if (this.nextDebitOutcome) {
      const outcome = this.nextDebitOutcome
      this.nextDebitOutcome = null
      return outcome
    }

    const key = this.key(params.employeeId, params.locationId)

    if (!this.balances.has(key)) {
      return { outcome: 'INVALID_DIMENSIONS' }
    }

    const existingTransaction = this.transactions.get(params.idempotencyKey)
    if (existingTransaction) {
      return { outcome: 'SUCCESS', ...existingTransaction }
    }

    const currentBalance = this.balances.get(key)!

    if (currentBalance < params.days) {
      return { outcome: 'INSUFFICIENT_BALANCE', currentBalance }
    }

    const balanceAfter = currentBalance - params.days
    this.balances.set(key, balanceAfter)

    const transactionId = randomUUID()
    this.transactions.set(params.idempotencyKey, {
      transactionId,
      balanceAfter,
    })

    return { outcome: 'SUCCESS', transactionId, balanceAfter }
  }

  async getTransactionStatus(
    idempotencyKey: string,
  ): Promise<HcmTransactionStatusResult> {
    const transaction = this.transactions.get(idempotencyKey)

    if (!transaction) {
      return { outcome: 'NOT_FOUND' }
    }

    return { outcome: 'PROCESSED', ...transaction }
  }
}
