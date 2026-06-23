import { beforeEach, describe, expect, it } from 'vitest'
import { InMemoryTimeOffRequestsRepository } from '../../../../../test/repositories/in-memory-time-off-requests-repository.js'
import { EditTimeOffRequestUseCase } from './edit-time-off-request.js'
import { TimeOffRequest } from '../../enterprise/entities/time-off-request.js'
import { ResourceNotFoundError } from '../../../../core/errors/resource-not-found-error.js'
import { NotAllowedError } from '../../../../core/errors/not-allowed-error.js'
import { RequestNotEditableError } from './errors/request-not-editable-error.js'
import { InvalidDaysRequestedError } from './errors/invalid-days-requested-error.js'

let repository: InMemoryTimeOffRequestsRepository
let sut: EditTimeOffRequestUseCase

beforeEach(() => {
  repository = new InMemoryTimeOffRequestsRepository()
  sut = new EditTimeOffRequestUseCase(repository)
})

async function createRejectedRequest() {
  const request = TimeOffRequest.create({
    employeeId: 'employee-1',
    locationId: 'location-1',
    startDate: new Date('2026-01-01'),
    endDate: new Date('2026-01-02'),
    daysRequested: 2,
  })
  request.managerReject('manager-1', 'denied')
  await repository.create(request)

  return request
}

describe('EditTimeOffRequestUseCase', () => {
  it('reopens a REJECTED/NOT_APPROVED request to PENDING_APPROVAL with new data', async () => {
    const request = await createRejectedRequest()

    const result = await sut.execute({
      requestId: request.id.toString(),
      employeeId: 'employee-1',
      startDate: new Date('2026-02-01'),
      endDate: new Date('2026-02-02'),
      daysRequested: 1,
    })

    expect(result.isRight()).toBe(true)
    expect(request.status).toBe('PENDING_APPROVAL')
    expect(request.daysRequested).toBe(1)
  })

  it('returns ResourceNotFoundError for an unknown request', async () => {
    const result = await sut.execute({
      requestId: 'unknown-id',
      employeeId: 'employee-1',
      startDate: new Date(),
      endDate: new Date(),
      daysRequested: 1,
    })

    expect(result.isLeft()).toBe(true)
    expect(result.isLeft() && result.value).toBeInstanceOf(
      ResourceNotFoundError,
    )
  })

  it('returns NotAllowedError when the requester is not the owner', async () => {
    const request = await createRejectedRequest()

    const result = await sut.execute({
      requestId: request.id.toString(),
      employeeId: 'someone-else',
      startDate: new Date('2026-02-01'),
      endDate: new Date('2026-02-02'),
      daysRequested: 1,
    })

    expect(result.isLeft()).toBe(true)
    expect(result.isLeft() && result.value).toBeInstanceOf(NotAllowedError)
  })

  it('returns RequestNotEditableError for requests not in REJECTED/NOT_APPROVED', async () => {
    const request = TimeOffRequest.create({
      employeeId: 'employee-1',
      locationId: 'location-1',
      startDate: new Date('2026-01-01'),
      endDate: new Date('2026-01-02'),
      daysRequested: 2,
    })
    await repository.create(request)

    const result = await sut.execute({
      requestId: request.id.toString(),
      employeeId: 'employee-1',
      startDate: new Date('2026-02-01'),
      endDate: new Date('2026-02-02'),
      daysRequested: 1,
    })

    expect(result.isLeft()).toBe(true)
    expect(result.isLeft() && result.value).toBeInstanceOf(
      RequestNotEditableError,
    )
  })

  it('validates daysRequested before touching the repository', async () => {
    const request = await createRejectedRequest()

    const result = await sut.execute({
      requestId: request.id.toString(),
      employeeId: 'employee-1',
      startDate: new Date('2026-02-01'),
      endDate: new Date('2026-02-02'),
      daysRequested: 1.7,
    })

    expect(result.isLeft()).toBe(true)
    expect(result.isLeft() && result.value).toBeInstanceOf(
      InvalidDaysRequestedError,
    )
    expect(request.status).toBe('NOT_APPROVED')
  })
})
