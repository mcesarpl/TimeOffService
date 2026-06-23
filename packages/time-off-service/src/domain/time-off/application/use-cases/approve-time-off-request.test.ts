import { beforeEach, describe, expect, it } from 'vitest'
import { InMemoryTimeOffRequestsRepository } from '../../../../../test/repositories/in-memory-time-off-requests-repository.js'
import { InMemoryHcmGateway } from '../../../../../test/gateways/in-memory-hcm-gateway.js'
import { ApproveTimeOffRequestUseCase } from './approve-time-off-request.js'
import { TimeOffRequest } from '../../enterprise/entities/time-off-request.js'
import { ResourceNotFoundError } from '../../../../core/errors/resource-not-found-error.js'
import { NotAllowedError } from '../../../../core/errors/not-allowed-error.js'

let repository: InMemoryTimeOffRequestsRepository
let hcmGateway: InMemoryHcmGateway
let sut: ApproveTimeOffRequestUseCase

beforeEach(() => {
  repository = new InMemoryTimeOffRequestsRepository()
  hcmGateway = new InMemoryHcmGateway()
  sut = new ApproveTimeOffRequestUseCase(repository, hcmGateway)
})

async function createPendingRequest(daysRequested = 2) {
  const request = TimeOffRequest.create({
    employeeId: 'employee-1',
    locationId: 'location-1',
    startDate: new Date('2026-01-01'),
    endDate: new Date('2026-01-02'),
    daysRequested,
  })
  await repository.create(request)

  return request
}

describe('ApproveTimeOffRequestUseCase', () => {
  it('approves and debits the HCM when balance is still sufficient', async () => {
    hcmGateway.seedBalance('employee-1', 'location-1', 5)
    const request = await createPendingRequest(2)

    const result = await sut.execute({
      requestId: request.id.toString(),
      managerId: 'manager-1',
    })

    expect(result.isRight()).toBe(true)
    expect(request.status).toBe('APPROVED')

    const balance = await hcmGateway.getBalance('employee-1', 'location-1')
    expect(balance).toMatchObject({ balance: 3 })
  })

  it('returns ResourceNotFoundError for an unknown request', async () => {
    const result = await sut.execute({
      requestId: 'unknown-id',
      managerId: 'manager-1',
    })

    expect(result.isLeft()).toBe(true)
    expect(result.isLeft() && result.value).toBeInstanceOf(
      ResourceNotFoundError,
    )
  })

  it('returns NotAllowedError when the request is not PENDING_APPROVAL', async () => {
    hcmGateway.seedBalance('employee-1', 'location-1', 5)
    const request = await createPendingRequest(2)
    request.managerReject('manager-1', 'denied')

    const result = await sut.execute({
      requestId: request.id.toString(),
      managerId: 'manager-1',
    })

    expect(result.isLeft()).toBe(true)
    expect(result.isLeft() && result.value).toBeInstanceOf(NotAllowedError)
  })

  it('rejects (REJECTED) when the balance dropped below the requested days since creation', async () => {
    hcmGateway.seedBalance('employee-1', 'location-1', 5)
    const request = await createPendingRequest(4)

    // Balance changed by something outside our system (e.g. another debit)
    // between creation and approval — the pessimistic revalidation must
    // catch this.
    hcmGateway.seedBalance('employee-1', 'location-1', 2)

    const result = await sut.execute({
      requestId: request.id.toString(),
      managerId: 'manager-1',
    })

    expect(result.isRight()).toBe(true)
    expect(request.status).toBe('REJECTED')
    expect(request.rejectionReason).toBeTruthy()
  })

  it('falls back to RECONCILING when the balance lookup is ambiguous', async () => {
    hcmGateway.seedBalance('employee-1', 'location-1', 5)
    const request = await createPendingRequest(2)
    hcmGateway.forceNextBalanceOutcome({
      outcome: 'AMBIGUOUS',
      reason: 'timeout',
    })

    const result = await sut.execute({
      requestId: request.id.toString(),
      managerId: 'manager-1',
    })

    expect(result.isRight()).toBe(true)
    expect(request.status).toBe('RECONCILING')
    expect(request.idempotencyKey).toBeTruthy()
  })

  it('falls back to RECONCILING when the debit response is ambiguous, never assuming success', async () => {
    hcmGateway.seedBalance('employee-1', 'location-1', 5)
    const request = await createPendingRequest(2)
    hcmGateway.forceNextDebitOutcome({
      outcome: 'AMBIGUOUS',
      reason: 'connection reset',
    })

    const result = await sut.execute({
      requestId: request.id.toString(),
      managerId: 'manager-1',
    })

    expect(result.isRight()).toBe(true)
    expect(request.status).toBe('RECONCILING')

    // Balance must be untouched: we never assume the debit succeeded.
    const balance = await hcmGateway.getBalance('employee-1', 'location-1')
    expect(balance).toMatchObject({ balance: 5 })
  })

  it('rejects (REJECTED) when the HCM itself reports insufficient balance at debit time', async () => {
    hcmGateway.seedBalance('employee-1', 'location-1', 5)
    const request = await createPendingRequest(2)
    hcmGateway.forceNextDebitOutcome({
      outcome: 'INSUFFICIENT_BALANCE',
      currentBalance: 1,
    })

    const result = await sut.execute({
      requestId: request.id.toString(),
      managerId: 'manager-1',
    })

    expect(result.isRight()).toBe(true)
    expect(request.status).toBe('REJECTED')
  })

  it('accounts for balance reserved by other pending requests of the same employee+location', async () => {
    hcmGateway.seedBalance('employee-1', 'location-1', 5)
    const requestA = await createPendingRequest(3)
    const requestB = await createPendingRequest(4)

    const result = await sut.execute({
      requestId: requestA.id.toString(),
      managerId: 'manager-1',
    })

    // requestA needs 3, but requestB (still pending) reserves 4 of the 5
    // available, leaving only 1 for requestA.
    expect(result.isRight()).toBe(true)
    expect(requestA.status).toBe('REJECTED')
    expect(requestB.status).toBe('PENDING_APPROVAL')
  })

  it('rejects a second concurrent approval attempt on the same request', async () => {
    hcmGateway.seedBalance('employee-1', 'location-1', 5)
    const request = await createPendingRequest(2)

    const [first, second] = await Promise.all([
      sut.execute({ requestId: request.id.toString(), managerId: 'manager-a' }),
      sut.execute({ requestId: request.id.toString(), managerId: 'manager-b' }),
    ])

    const rights = [first, second].filter((r) => r.isRight())
    const lefts = [first, second].filter((r) => r.isLeft())

    expect(rights).toHaveLength(1)
    expect(lefts).toHaveLength(1)
    expect(lefts[0].isLeft() && lefts[0].value).toBeInstanceOf(NotAllowedError)
  })
})
