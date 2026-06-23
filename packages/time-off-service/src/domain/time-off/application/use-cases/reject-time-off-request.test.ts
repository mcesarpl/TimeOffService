import { beforeEach, describe, expect, it } from 'vitest'
import { InMemoryTimeOffRequestsRepository } from '../../../../../test/repositories/in-memory-time-off-requests-repository.js'
import { RejectTimeOffRequestUseCase } from './reject-time-off-request.js'
import { TimeOffRequest } from '../../enterprise/entities/time-off-request.js'
import { ResourceNotFoundError } from '../../../../core/errors/resource-not-found-error.js'
import { NotAllowedError } from '../../../../core/errors/not-allowed-error.js'

let repository: InMemoryTimeOffRequestsRepository
let sut: RejectTimeOffRequestUseCase

beforeEach(() => {
  repository = new InMemoryTimeOffRequestsRepository()
  sut = new RejectTimeOffRequestUseCase(repository)
})

describe('RejectTimeOffRequestUseCase', () => {
  it('moves a PENDING_APPROVAL request to NOT_APPROVED', async () => {
    const request = TimeOffRequest.create({
      employeeId: 'employee-1',
      locationId: 'location-1',
      startDate: new Date(),
      endDate: new Date(),
      daysRequested: 1,
    })
    await repository.create(request)

    const result = await sut.execute({
      requestId: request.id.toString(),
      managerId: 'manager-1',
      reason: 'team is short-staffed that week',
    })

    expect(result.isRight()).toBe(true)
    expect(request.status).toBe('NOT_APPROVED')
    expect(request.rejectionReason).toBe('team is short-staffed that week')
  })

  it('returns ResourceNotFoundError for an unknown request', async () => {
    const result = await sut.execute({
      requestId: 'unknown-id',
      managerId: 'manager-1',
      reason: 'denied',
    })

    expect(result.isLeft()).toBe(true)
    expect(result.isLeft() && result.value).toBeInstanceOf(
      ResourceNotFoundError,
    )
  })

  it('returns NotAllowedError when the request is not PENDING_APPROVAL', async () => {
    const request = TimeOffRequest.create({
      employeeId: 'employee-1',
      locationId: 'location-1',
      startDate: new Date(),
      endDate: new Date(),
      daysRequested: 1,
    })
    request.managerReject('manager-1', 'already denied')
    await repository.create(request)

    const result = await sut.execute({
      requestId: request.id.toString(),
      managerId: 'manager-1',
      reason: 'denied again',
    })

    expect(result.isLeft()).toBe(true)
    expect(result.isLeft() && result.value).toBeInstanceOf(NotAllowedError)
  })
})
