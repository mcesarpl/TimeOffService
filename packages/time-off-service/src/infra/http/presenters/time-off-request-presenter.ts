import type { TimeOffRequest } from '../../../domain/time-off/enterprise/entities/time-off-request.js'

export class TimeOffRequestPresenter {
  static toHTTP(timeOffRequest: TimeOffRequest) {
    return {
      id: timeOffRequest.id.toString(),
      employeeId: timeOffRequest.employeeId,
      locationId: timeOffRequest.locationId,
      startDate: timeOffRequest.startDate,
      endDate: timeOffRequest.endDate,
      daysRequested: timeOffRequest.daysRequested,
      status: timeOffRequest.status,
      createdAt: timeOffRequest.createdAt,
      updatedAt: timeOffRequest.updatedAt,
      decidedAt: timeOffRequest.decidedAt,
      decidedByManagerId: timeOffRequest.decidedByManagerId,
      rejectionReason: timeOffRequest.rejectionReason,
      reconciliationNote: timeOffRequest.reconciliationNote,
    }
  }
}
