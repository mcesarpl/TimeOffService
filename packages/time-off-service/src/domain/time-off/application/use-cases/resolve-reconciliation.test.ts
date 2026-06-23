import { beforeEach, describe, expect, it } from 'vitest'
import { InMemoryTimeOffRequestsRepository } from '../../../../../test/repositories/in-memory-time-off-requests-repository.js'
import { ResolveReconciliationUseCase } from './resolve-reconciliation.js'
import { TimeOffRequest } from '../../enterprise/entities/time-off-request.js'
import { ResourceNotFoundError } from '../../../../core/errors/resource-not-found-error.js'
import { NotAllowedError } from '../../../../core/errors/not-allowed-error.js'

let repository: InMemoryTimeOffRequestsRepository
let sut: ResolveReconciliationUseCase

beforeEach(() => {
  repository = new InMemoryTimeOffRequestsRepository()
  sut = new ResolveReconciliationUseCase(repository)
})

async function createReconcilingRequest() {
  const request = TimeOffRequest.create({
    employeeId: 'employee-1',
    locationId: 'location-1',
    startDate: new Date(),
    endDate: new Date(),
    daysRequested: 2,
  })
  request.startProcessing('manager-1')
  request.markAsReconciling('idem-1', 'ambiguous HCM response')
  await repository.create(request)

  return request
}

describe('ResolveReconciliationUseCase', () => {
  it('resolves to APPROVED', async () => {
    const request = await createReconcilingRequest()

    const result = await sut.execute({
      requestId: request.id.toString(),
      outcome: 'APPROVED',
    })

    expect(result.isRight()).toBe(true)
    expect(request.status).toBe('APPROVED')
  })

  it('resolves to NOT_APPROVED', async () => {
    const request = await createReconcilingRequest()

    const result = await sut.execute({
      requestId: request.id.toString(),
      outcome: 'NOT_APPROVED',
    })

    expect(result.isRight()).toBe(true)
    expect(request.status).toBe('NOT_APPROVED')
  })

  it('returns ResourceNotFoundError for an unknown request', async () => {
    const result = await sut.execute({
      requestId: 'unknown-id',
      outcome: 'APPROVED',
    })

    expect(result.isLeft()).toBe(true)
    expect(result.isLeft() && result.value).toBeInstanceOf(
      ResourceNotFoundError,
    )
  })

  it('returns NotAllowedError when the request is not RECONCILING', async () => {
    const request = TimeOffRequest.create({
      employeeId: 'employee-1',
      locationId: 'location-1',
      startDate: new Date(),
      endDate: new Date(),
      daysRequested: 2,
    })
    await repository.create(request)

    const result = await sut.execute({
      requestId: request.id.toString(),
      outcome: 'APPROVED',
    })

    expect(result.isLeft()).toBe(true)
    expect(result.isLeft() && result.value).toBeInstanceOf(NotAllowedError)
  })
})
