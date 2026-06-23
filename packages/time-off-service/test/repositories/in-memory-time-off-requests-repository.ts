import {
  TimeOffRequest,
  TimeOffRequestStatus,
} from '../../src/domain/time-off/enterprise/entities/time-off-request.js'
import { TimeOffRequestsRepository } from '../../src/domain/time-off/application/repositories/time-off-requests-repository.js'

export class InMemoryTimeOffRequestsRepository extends TimeOffRequestsRepository {
  public items: TimeOffRequest[] = []

  async create(request: TimeOffRequest): Promise<void> {
    this.items.push(request)
  }

  async save(request: TimeOffRequest): Promise<void> {
    const index = this.items.findIndex((item) => item.id.equals(request.id))

    if (index >= 0) {
      this.items[index] = request
    }
  }

  async findById(id: string): Promise<TimeOffRequest | null> {
    const request = this.items.find((item) => item.id.toString() === id)

    return request ?? null
  }

  async findManyPendingOrReconciling(): Promise<TimeOffRequest[]> {
    return this.items.filter(
      (item) =>
        item.status === TimeOffRequestStatus.PENDING_APPROVAL ||
        item.status === TimeOffRequestStatus.RECONCILING,
    )
  }

  async findManyByEmployeeId(employeeId: string): Promise<TimeOffRequest[]> {
    return this.items.filter((item) => item.isOwnedBy(employeeId))
  }

  async sumReservedDays(
    employeeId: string,
    locationId: string,
  ): Promise<number> {
    return this.items
      .filter(
        (item) =>
          item.employeeId === employeeId &&
          item.locationId === locationId &&
          item.isReservingBalance(),
      )
      .reduce((total, item) => total + item.daysRequested, 0)
  }

  async startProcessing(
    id: string,
    managerId: string,
  ): Promise<TimeOffRequest | null> {
    const request = this.items.find((item) => item.id.toString() === id)

    if (!request || request.status !== TimeOffRequestStatus.PENDING_APPROVAL) {
      return null
    }

    request.startProcessing(managerId)

    return request
  }
}
