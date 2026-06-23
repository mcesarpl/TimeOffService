import { beforeEach, describe, expect, it } from 'vitest'
import { InMemoryTimeOffRequestsRepository } from '../../../../../test/repositories/in-memory-time-off-requests-repository.js'
import { FetchMyTimeOffRequestsUseCase } from './fetch-my-time-off-requests.js'
import { TimeOffRequest } from '../../enterprise/entities/time-off-request.js'

let repository: InMemoryTimeOffRequestsRepository
let sut: FetchMyTimeOffRequestsUseCase

beforeEach(() => {
  repository = new InMemoryTimeOffRequestsRepository()
  sut = new FetchMyTimeOffRequestsUseCase(repository)
})

describe('FetchMyTimeOffRequestsUseCase', () => {
  it('returns only the requests owned by the given employeeId', async () => {
    const mine = TimeOffRequest.create({
      employeeId: 'employee-1',
      locationId: 'location-1',
      startDate: new Date(),
      endDate: new Date(),
      daysRequested: 1,
    })
    const someoneElses = TimeOffRequest.create({
      employeeId: 'employee-2',
      locationId: 'location-1',
      startDate: new Date(),
      endDate: new Date(),
      daysRequested: 1,
    })

    await repository.create(mine)
    await repository.create(someoneElses)

    const result = await sut.execute({ employeeId: 'employee-1' })

    expect(result.isRight()).toBe(true)
    expect(result.isRight() ? result.value.timeOffRequests : []).toHaveLength(1)
  })
})
