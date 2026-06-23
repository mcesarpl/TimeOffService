import { beforeEach, describe, expect, it } from 'vitest'
import { HcmStoreService } from './hcm-store.service.js'

let store: HcmStoreService

beforeEach(() => {
  store = new HcmStoreService()
})

describe('HcmStoreService', () => {
  it('returns undefined balance for an unseeded combination', () => {
    expect(store.getBalance('employee-1', 'location-1')).toBeUndefined()
  })

  it('seeds and applies a bonus on top of the balance', () => {
    store.seedBalance('employee-1', 'location-1', 10)
    store.applyBonus('employee-1', 'location-1', 3)

    expect(store.getBalance('employee-1', 'location-1')).toBe(13)
  })

  it('debits successfully when there is enough balance', () => {
    store.seedBalance('employee-1', 'location-1', 10)

    const result = store.debit({
      employeeId: 'employee-1',
      locationId: 'location-1',
      days: 4,
      idempotencyKey: 'idem-1',
    })

    expect(result).toMatchObject({ status: 'SUCCESS', balanceAfter: 6 })
    expect(store.getBalance('employee-1', 'location-1')).toBe(6)
  })

  it('returns INVALID_DIMENSIONS for an unseeded combination', () => {
    const result = store.debit({
      employeeId: 'employee-1',
      locationId: 'location-1',
      days: 1,
      idempotencyKey: 'idem-1',
    })

    expect(result).toEqual({ status: 'INVALID_DIMENSIONS' })
  })

  it('returns INSUFFICIENT_BALANCE without mutating the balance', () => {
    store.seedBalance('employee-1', 'location-1', 2)

    const result = store.debit({
      employeeId: 'employee-1',
      locationId: 'location-1',
      days: 4,
      idempotencyKey: 'idem-1',
    })

    expect(result).toEqual({
      status: 'INSUFFICIENT_BALANCE',
      currentBalance: 2,
    })
    expect(store.getBalance('employee-1', 'location-1')).toBe(2)
  })

  it('is idempotent: replaying the same idempotencyKey returns the same result without double-debiting', () => {
    store.seedBalance('employee-1', 'location-1', 10)

    const first = store.debit({
      employeeId: 'employee-1',
      locationId: 'location-1',
      days: 4,
      idempotencyKey: 'idem-1',
    })
    const second = store.debit({
      employeeId: 'employee-1',
      locationId: 'location-1',
      days: 4,
      idempotencyKey: 'idem-1',
    })

    expect(first).toEqual(second)
    expect(store.getBalance('employee-1', 'location-1')).toBe(6)
  })

  it('looks up a transaction by idempotencyKey', () => {
    store.seedBalance('employee-1', 'location-1', 10)
    store.debit({
      employeeId: 'employee-1',
      locationId: 'location-1',
      days: 4,
      idempotencyKey: 'idem-1',
    })

    expect(store.getTransaction('idem-1')).toMatchObject({ balanceAfter: 6 })
    expect(store.getTransaction('unknown')).toBeUndefined()
  })
})
