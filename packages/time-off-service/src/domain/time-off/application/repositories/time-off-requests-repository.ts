import type { TimeOffRequest } from '../../enterprise/entities/time-off-request.js'

export abstract class TimeOffRequestsRepository {
  abstract create(request: TimeOffRequest): Promise<void>
  abstract save(request: TimeOffRequest): Promise<void>
  abstract findById(id: string): Promise<TimeOffRequest | null>
  abstract findManyPendingOrReconciling(): Promise<TimeOffRequest[]>
  abstract findManyByEmployeeId(employeeId: string): Promise<TimeOffRequest[]>

  /** Sum of daysRequested for requests of this employee+location currently
   * holding a reservation against the balance (PENDING_APPROVAL or
   * PROCESSING) — see TRD.md section 5. */
  abstract sumReservedDays(
    employeeId: string,
    locationId: string,
  ): Promise<number>

  /** Atomically transitions a request from PENDING_APPROVAL to PROCESSING.
   * Returns the updated entity on success, or null if the request was not
   * found in PENDING_APPROVAL (already being processed, or in another
   * state) — this is the concurrency guard against double approval
   * described in TRD.md section 6.3. */
  abstract startProcessing(
    id: string,
    managerId: string,
  ): Promise<TimeOffRequest | null>
}
