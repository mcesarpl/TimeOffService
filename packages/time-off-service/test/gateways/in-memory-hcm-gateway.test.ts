import { describe, expect, it } from 'vitest'
import { InMemoryHcmGateway } from './in-memory-hcm-gateway.js'

describe('InMemoryHcmGateway', () => {
  it('returns INVALID_DIMENSIONS for an unseeded combination', async () => {
    const gateway = new InMemoryHcmGateway()

    const result = await gateway.getBalance('employee-1', 'location-1')

    expect(result.outcome).toBe('INVALID_DIMENSIONS')
  })

  it('returns the seeded balance', async () => {
    const gateway = new InMemoryHcmGateway()
    gateway.seedBalance('employee-1', 'location-1', 10)

    const result = await gateway.getBalance('employee-1', 'location-1')

    expect(result).toMatchObject({ outcome: 'FOUND', balance: 10 })
  })

  it('applies a bonus on top of the existing balance', async () => {
    const gateway = new InMemoryHcmGateway()
    gateway.seedBalance('employee-1', 'location-1', 10)
    gateway.applyBonus('employee-1', 'location-1', 3)

    const result = await gateway.getBalance('employee-1', 'location-1')

    expect(result).toMatchObject({ outcome: 'FOUND', balance: 13 })
  })

  it('debits successfully when there is enough balance', async () => {
    const gateway = new InMemoryHcmGateway()
    gateway.seedBalance('employee-1', 'location-1', 10)

    const result = await gateway.debit({
      employeeId: 'employee-1',
      locationId: 'location-1',
      days: 4,
      idempotencyKey: 'idem-1',
    })

    expect(result).toMatchObject({ outcome: 'SUCCESS', balanceAfter: 6 })
  })

  it('returns INSUFFICIENT_BALANCE without mutating balance', async () => {
    const gateway = new InMemoryHcmGateway()
    gateway.seedBalance('employee-1', 'location-1', 2)

    const result = await gateway.debit({
      employeeId: 'employee-1',
      locationId: 'location-1',
      days: 4,
      idempotencyKey: 'idem-1',
    })

    expect(result).toMatchObject({
      outcome: 'INSUFFICIENT_BALANCE',
      currentBalance: 2,
    })

    const balance = await gateway.getBalance('employee-1', 'location-1')
    expect(balance).toMatchObject({ balance: 2 })
  })

  it('is idempotent: replaying the same idempotencyKey does not double-debit', async () => {
    const gateway = new InMemoryHcmGateway()
    gateway.seedBalance('employee-1', 'location-1', 10)

    const first = await gateway.debit({
      employeeId: 'employee-1',
      locationId: 'location-1',
      days: 4,
      idempotencyKey: 'idem-1',
    })
    const second = await gateway.debit({
      employeeId: 'employee-1',
      locationId: 'location-1',
      days: 4,
      idempotencyKey: 'idem-1',
    })

    expect(first).toEqual(second)

    const balance = await gateway.getBalance('employee-1', 'location-1')
    expect(balance).toMatchObject({ balance: 6 })
  })

  it('reports transaction status by idempotencyKey', async () => {
    const gateway = new InMemoryHcmGateway()
    gateway.seedBalance('employee-1', 'location-1', 10)

    await gateway.debit({
      employeeId: 'employee-1',
      locationId: 'location-1',
      days: 4,
      idempotencyKey: 'idem-1',
    })

    const status = await gateway.getTransactionStatus('idem-1')
    expect(status).toMatchObject({ outcome: 'PROCESSED', balanceAfter: 6 })

    const unknown = await gateway.getTransactionStatus('unknown-key')
    expect(unknown).toMatchObject({ outcome: 'NOT_FOUND' })
  })

  it('allows tests to force an ambiguous balance lookup once', async () => {
    const gateway = new InMemoryHcmGateway()
    gateway.seedBalance('employee-1', 'location-1', 10)
    gateway.forceNextBalanceOutcome({ outcome: 'AMBIGUOUS', reason: 'timeout' })

    const first = await gateway.getBalance('employee-1', 'location-1')
    const second = await gateway.getBalance('employee-1', 'location-1')

    expect(first).toMatchObject({ outcome: 'AMBIGUOUS' })
    expect(second).toMatchObject({ outcome: 'FOUND', balance: 10 })
  })

  it('allows tests to force an ambiguous debit once', async () => {
    const gateway = new InMemoryHcmGateway()
    gateway.seedBalance('employee-1', 'location-1', 10)
    gateway.forceNextDebitOutcome({
      outcome: 'AMBIGUOUS',
      reason: 'connection reset',
    })

    const result = await gateway.debit({
      employeeId: 'employee-1',
      locationId: 'location-1',
      days: 4,
      idempotencyKey: 'idem-1',
    })

    expect(result).toMatchObject({ outcome: 'AMBIGUOUS' })

    const balance = await gateway.getBalance('employee-1', 'location-1')
    expect(balance).toMatchObject({ balance: 10 })
  })
})
