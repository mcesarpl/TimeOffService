import { describe, expect, it } from 'vitest'
import {
  TimeOffRequest,
  TimeOffRequestStatus,
  isValidDaysRequested,
} from './time-off-request.js'

function makeRequest() {
  return TimeOffRequest.create({
    employeeId: 'employee-1',
    locationId: 'location-1',
    startDate: new Date('2026-01-01'),
    endDate: new Date('2026-01-02'),
    daysRequested: 2,
  })
}

describe('TimeOffRequest', () => {
  it('starts as PENDING_APPROVAL', () => {
    const request = makeRequest()

    expect(request.status).toBe(TimeOffRequestStatus.PENDING_APPROVAL)
  })

  it('moves to PROCESSING when a manager starts approval', () => {
    const request = makeRequest()

    request.startProcessing('manager-1')

    expect(request.status).toBe(TimeOffRequestStatus.PROCESSING)
    expect(request.decidedByManagerId).toBe('manager-1')
  })

  it('cannot start processing twice', () => {
    const request = makeRequest()
    request.startProcessing('manager-1')

    expect(() => request.startProcessing('manager-2')).toThrow()
  })

  it('approves only from PROCESSING', () => {
    const request = makeRequest()

    expect(() => request.approve()).toThrow()

    request.startProcessing('manager-1')
    request.approve()

    expect(request.status).toBe(TimeOffRequestStatus.APPROVED)
    expect(request.decidedAt).not.toBeNull()
  })

  it('rejects for insufficient balance only from PROCESSING', () => {
    const request = makeRequest()
    request.startProcessing('manager-1')

    request.rejectForInsufficientBalance('balance dropped below requested days')

    expect(request.status).toBe(TimeOffRequestStatus.REJECTED)
    expect(request.rejectionReason).toBeTruthy()
  })

  it('marks as RECONCILING only from PROCESSING', () => {
    const request = makeRequest()
    request.startProcessing('manager-1')

    request.markAsReconciling('idem-key-1', 'HCM debit call timed out')

    expect(request.status).toBe(TimeOffRequestStatus.RECONCILING)
    expect(request.idempotencyKey).toBe('idem-key-1')
  })

  it('manager rejects only from PENDING_APPROVAL', () => {
    const request = makeRequest()

    request.managerReject('manager-1', 'team is short-staffed that week')

    expect(request.status).toBe(TimeOffRequestStatus.NOT_APPROVED)
  })

  it('resolves reconciliation only from RECONCILING', () => {
    const request = makeRequest()
    request.startProcessing('manager-1')
    request.markAsReconciling('idem-key-1', 'ambiguous HCM response')

    request.resolveReconciliation('APPROVED')

    expect(request.status).toBe(TimeOffRequestStatus.APPROVED)
  })

  it('allows editing only from REJECTED or NOT_APPROVED, reopening to PENDING_APPROVAL', () => {
    const request = makeRequest()

    expect(() =>
      request.edit({
        startDate: new Date('2026-02-01'),
        endDate: new Date('2026-02-02'),
        daysRequested: 1,
      }),
    ).toThrow()

    request.managerReject('manager-1', 'denied')
    request.edit({
      startDate: new Date('2026-02-01'),
      endDate: new Date('2026-02-02'),
      daysRequested: 1,
    })

    expect(request.status).toBe(TimeOffRequestStatus.PENDING_APPROVAL)
    expect(request.daysRequested).toBe(1)
    expect(request.rejectionReason).toBeNull()
  })

  it('isOwnedBy checks the employeeId', () => {
    const request = makeRequest()

    expect(request.isOwnedBy('employee-1')).toBe(true)
    expect(request.isOwnedBy('someone-else')).toBe(false)
  })

  it('isReservingBalance is true for PENDING_APPROVAL and PROCESSING only', () => {
    const request = makeRequest()
    expect(request.isReservingBalance()).toBe(true)

    request.startProcessing('manager-1')
    expect(request.isReservingBalance()).toBe(true)

    request.approve()
    expect(request.isReservingBalance()).toBe(false)
  })
})

describe('isValidDaysRequested', () => {
  it('accepts positive integers', () => {
    expect(isValidDaysRequested(1)).toBe(true)
    expect(isValidDaysRequested(5)).toBe(true)
  })

  it('accepts half-days', () => {
    expect(isValidDaysRequested(1.5)).toBe(true)
    expect(isValidDaysRequested(0.5)).toBe(true)
  })

  it('rejects zero, negatives, and arbitrary fractions', () => {
    expect(isValidDaysRequested(0)).toBe(false)
    expect(isValidDaysRequested(-1)).toBe(false)
    expect(isValidDaysRequested(1.3)).toBe(false)
    expect(isValidDaysRequested(2.7)).toBe(false)
  })
})
