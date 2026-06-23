import { beforeEach, describe, expect, it } from 'vitest'
import { InMemoryTimeOffRequestsRepository } from '../../../../../test/repositories/in-memory-time-off-requests-repository.js'
import { InMemoryHcmGateway } from '../../../../../test/gateways/in-memory-hcm-gateway.js'
import { CreateTimeOffRequestUseCase } from './create-time-off-request.js'
import { InvalidDaysRequestedError } from './errors/invalid-days-requested-error.js'
import { InvalidDimensionsError } from './errors/invalid-dimensions-error.js'
import { HcmUnavailableError } from './errors/hcm-unavailable-error.js'
import { InsufficientBalanceError } from './errors/insufficient-balance-error.js'

let repository: InMemoryTimeOffRequestsRepository
let hcmGateway: InMemoryHcmGateway
let sut: CreateTimeOffRequestUseCase

beforeEach(() => {
  repository = new InMemoryTimeOffRequestsRepository()
  hcmGateway = new InMemoryHcmGateway()
  sut = new CreateTimeOffRequestUseCase(repository, hcmGateway)
})

function validInput() {
  return {
    employeeId: 'employee-1',
    locationId: 'location-1',
    startDate: new Date('2026-01-01'),
    endDate: new Date('2026-01-03'),
    daysRequested: 3,
  }
}

describe('CreateTimeOffRequestUseCase', () => {
  it('creates a request when there is enough balance', async () => {
    hcmGateway.seedBalance('employee-1', 'location-1', 5)

    const result = await sut.execute(validInput())

    expect(result.isRight()).toBe(true)
    expect(repository.items).toHaveLength(1)
    expect(repository.items[0].status).toBe('PENDING_APPROVAL')
  })

  it('rejects an invalid daysRequested before calling the HCM', async () => {
    const result = await sut.execute({ ...validInput(), daysRequested: 1.3 })

    expect(result.isLeft()).toBe(true)
    expect(result.isLeft() && result.value).toBeInstanceOf(
      InvalidDaysRequestedError,
    )
    expect(repository.items).toHaveLength(0)
  })

  it('rejects when the employeeId+locationId combination is invalid', async () => {
    const result = await sut.execute(validInput())

    expect(result.isLeft()).toBe(true)
    expect(result.isLeft() && result.value).toBeInstanceOf(
      InvalidDimensionsError,
    )
  })

  it('rejects when the HCM response is ambiguous, never treating it as success', async () => {
    hcmGateway.seedBalance('employee-1', 'location-1', 5)
    hcmGateway.forceNextBalanceOutcome({
      outcome: 'AMBIGUOUS',
      reason: 'timeout',
    })

    const result = await sut.execute(validInput())

    expect(result.isLeft()).toBe(true)
    expect(result.isLeft() && result.value).toBeInstanceOf(HcmUnavailableError)
    expect(repository.items).toHaveLength(0)
  })

  it('rejects when the requested days exceed the HCM balance', async () => {
    hcmGateway.seedBalance('employee-1', 'location-1', 2)

    const result = await sut.execute(validInput())

    expect(result.isLeft()).toBe(true)
    expect(result.isLeft() && result.value).toBeInstanceOf(
      InsufficientBalanceError,
    )
  })

  it('accounts for days already reserved by other pending requests of the same employee+location', async () => {
    hcmGateway.seedBalance('employee-1', 'location-1', 5)

    const first = await sut.execute({ ...validInput(), daysRequested: 4 })
    expect(first.isRight()).toBe(true)

    const second = await sut.execute({ ...validInput(), daysRequested: 2 })

    expect(second.isLeft()).toBe(true)
    expect(second.isLeft() && second.value).toBeInstanceOf(
      InsufficientBalanceError,
    )
  })

  it('ignores reservations from other employees/locations', async () => {
    hcmGateway.seedBalance('employee-1', 'location-1', 5)
    hcmGateway.seedBalance('employee-2', 'location-1', 5)

    const otherEmployee = await sut.execute({
      ...validInput(),
      employeeId: 'employee-2',
      daysRequested: 4,
    })
    expect(otherEmployee.isRight()).toBe(true)

    const result = await sut.execute(validInput())

    expect(result.isRight()).toBe(true)
  })
})
