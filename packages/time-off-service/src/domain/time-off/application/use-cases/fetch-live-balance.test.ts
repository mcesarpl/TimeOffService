import { beforeEach, describe, expect, it } from 'vitest'
import { InMemoryHcmGateway } from '../../../../../test/gateways/in-memory-hcm-gateway.js'
import { FetchLiveBalanceUseCase } from './fetch-live-balance.js'
import { InvalidDimensionsError } from './errors/invalid-dimensions-error.js'
import { HcmUnavailableError } from './errors/hcm-unavailable-error.js'

let hcmGateway: InMemoryHcmGateway
let sut: FetchLiveBalanceUseCase

beforeEach(() => {
  hcmGateway = new InMemoryHcmGateway()
  sut = new FetchLiveBalanceUseCase(hcmGateway)
})

describe('FetchLiveBalanceUseCase', () => {
  it('returns the live balance from the HCM', async () => {
    hcmGateway.seedBalance('employee-1', 'location-1', 7)

    const result = await sut.execute({
      employeeId: 'employee-1',
      locationId: 'location-1',
    })

    expect(result.isRight()).toBe(true)
    expect(result.isRight() && result.value.balance).toBe(7)
  })

  it('returns InvalidDimensionsError for an unknown combination', async () => {
    const result = await sut.execute({
      employeeId: 'employee-1',
      locationId: 'location-1',
    })

    expect(result.isLeft()).toBe(true)
    expect(result.isLeft() && result.value).toBeInstanceOf(
      InvalidDimensionsError,
    )
  })

  it('returns HcmUnavailableError on an ambiguous response, never a stale/fake balance', async () => {
    hcmGateway.seedBalance('employee-1', 'location-1', 7)
    hcmGateway.forceNextBalanceOutcome({
      outcome: 'AMBIGUOUS',
      reason: 'timeout',
    })

    const result = await sut.execute({
      employeeId: 'employee-1',
      locationId: 'location-1',
    })

    expect(result.isLeft()).toBe(true)
    expect(result.isLeft() && result.value).toBeInstanceOf(HcmUnavailableError)
  })
})
