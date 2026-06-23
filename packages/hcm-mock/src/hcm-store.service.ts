import { randomUUID } from 'node:crypto'
import { Injectable } from '@nestjs/common'

export type DebitResult =
  | { status: 'SUCCESS'; transactionId: string; balanceAfter: number }
  | { status: 'INSUFFICIENT_BALANCE'; currentBalance: number }
  | { status: 'INVALID_DIMENSIONS' }

interface Transaction {
  transactionId: string
  balanceAfter: number
}

/**
 * In-memory state for the HCM mock. Balances are seeded/adjusted through the
 * /admin endpoints (see TRD.md section 8.2) to simulate external changes
 * such as a work-anniversary bonus, independently of any debit traffic
 * coming from time-off-service.
 */
@Injectable()
export class HcmStoreService {
  private balances = new Map<string, number>()
  private transactions = new Map<string, Transaction>()

  private key(employeeId: string, locationId: string) {
    return `${employeeId}:${locationId}`
  }

  getBalance(employeeId: string, locationId: string): number | undefined {
    return this.balances.get(this.key(employeeId, locationId))
  }

  seedBalance(employeeId: string, locationId: string, balance: number) {
    this.balances.set(this.key(employeeId, locationId), balance)
  }

  applyBonus(employeeId: string, locationId: string, days: number) {
    const key = this.key(employeeId, locationId)
    const current = this.balances.get(key) ?? 0
    this.balances.set(key, current + days)
  }

  debit(params: {
    employeeId: string
    locationId: string
    days: number
    idempotencyKey: string
  }): DebitResult {
    const key = this.key(params.employeeId, params.locationId)

    if (!this.balances.has(key)) {
      return { status: 'INVALID_DIMENSIONS' }
    }

    const existing = this.transactions.get(params.idempotencyKey)
    if (existing) {
      return { status: 'SUCCESS', ...existing }
    }

    const currentBalance = this.balances.get(key)!

    if (currentBalance < params.days) {
      return { status: 'INSUFFICIENT_BALANCE', currentBalance }
    }

    const balanceAfter = currentBalance - params.days
    this.balances.set(key, balanceAfter)

    const transactionId = randomUUID()
    this.transactions.set(params.idempotencyKey, {
      transactionId,
      balanceAfter,
    })

    return { status: 'SUCCESS', transactionId, balanceAfter }
  }

  getTransaction(idempotencyKey: string): Transaction | undefined {
    return this.transactions.get(idempotencyKey)
  }
}
