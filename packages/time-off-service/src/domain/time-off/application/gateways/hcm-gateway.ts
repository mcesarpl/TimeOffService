export interface HcmDebitParams {
  employeeId: string
  locationId: string
  days: number
  idempotencyKey: string
}

export type HcmBalanceLookupResult =
  | { outcome: 'FOUND'; balance: number; asOf: Date }
  | { outcome: 'INVALID_DIMENSIONS' }
  | { outcome: 'AMBIGUOUS'; reason: string }

export type HcmDebitResult =
  | { outcome: 'SUCCESS'; transactionId: string; balanceAfter: number }
  | { outcome: 'INSUFFICIENT_BALANCE'; currentBalance: number }
  | { outcome: 'INVALID_DIMENSIONS' }
  | { outcome: 'AMBIGUOUS'; reason: string }

export type HcmTransactionStatusResult =
  | { outcome: 'PROCESSED'; transactionId: string; balanceAfter: number }
  | { outcome: 'NOT_FOUND' }
  | { outcome: 'AMBIGUOUS'; reason: string }

/**
 * Gateway to the HCM system. Every method returns a discriminated outcome
 * instead of throwing for expected business outcomes (insufficient balance,
 * invalid dimensions) — `AMBIGUOUS` is reserved for responses that cannot be
 * interpreted with confidence (timeout, malformed payload, unexpected
 * status), so callers are forced to handle it defensively rather than
 * silently treating it as success.
 */
export abstract class HcmGateway {
  abstract getBalance(
    employeeId: string,
    locationId: string,
  ): Promise<HcmBalanceLookupResult>

  abstract debit(params: HcmDebitParams): Promise<HcmDebitResult>

  abstract getTransactionStatus(
    idempotencyKey: string,
  ): Promise<HcmTransactionStatusResult>
}
