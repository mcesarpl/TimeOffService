import { beforeEach, describe, expect, it } from 'vitest'
import { InMemoryTimeOffRequestsRepository } from '../../../../../test/repositories/in-memory-time-off-requests-repository.js'
import { FetchPendingRequestsForManagerUseCase } from './fetch-pending-requests-for-manager.js'
import { TimeOffRequest } from '../../enterprise/entities/time-off-request.js'

let repository: InMemoryTimeOffRequestsRepository
let sut: FetchPendingRequestsForManagerUseCase

beforeEach(() => {
  repository = new InMemoryTimeOffRequestsRepository()
  sut = new FetchPendingRequestsForManagerUseCase(repository)
})

function makeRequest() {
  return TimeOffRequest.create({
    employeeId: 'employee-1',
    locationId: 'location-1',
    startDate: new Date(),
    endDate: new Date(),
    daysRequested: 1,
  })
}

describe('FetchPendingRequestsForManagerUseCase', () => {
  it('returns only PENDING_APPROVAL and RECONCILING requests', async () => {
    const pending = makeRequest()

    const reconciling = makeRequest()
    reconciling.startProcessing('manager-1')
    reconciling.markAsReconciling('idem-1', 'ambiguous response')

    const approved = makeRequest()
    approved.startProcessing('manager-1')
    approved.approve()

    const notApproved = makeRequest()
    notApproved.managerReject('manager-1', 'denied')

    await repository.create(pending)
    await repository.create(reconciling)
    await repository.create(approved)
    await repository.create(notApproved)

    const result = await sut.execute()

    expect(result.isRight()).toBe(true)
    const ids = result.isRight()
      ? result.value.timeOffRequests.map((r) => r.id.toString())
      : []

    expect(ids).toHaveLength(2)
    expect(ids).toEqual(
      expect.arrayContaining([
        pending.id.toString(),
        reconciling.id.toString(),
      ]),
    )
  })
})
