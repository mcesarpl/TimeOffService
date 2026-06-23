import type { UniqueEntityID } from '../../../../core/entities/unique-entity-id.js'
import type { Optional } from '../../../../core/types/optional.js'
import { Entity } from '../../../../core/entities/entity.js'

export enum TimeOffRequestStatus {
  PENDING_APPROVAL = 'PENDING_APPROVAL',
  PROCESSING = 'PROCESSING',
  APPROVED = 'APPROVED',
  REJECTED = 'REJECTED',
  NOT_APPROVED = 'NOT_APPROVED',
  RECONCILING = 'RECONCILING',
}

export interface TimeOffRequestProps {
  employeeId: string
  locationId: string
  startDate: Date
  endDate: Date
  daysRequested: number
  status: TimeOffRequestStatus
  createdAt: Date
  updatedAt?: Date | null
  decidedAt?: Date | null
  decidedByManagerId?: string | null
  rejectionReason?: string | null
  idempotencyKey?: string | null
  reconciliationNote?: string | null
}

export class InvalidTimeOffRequestTransitionError extends Error {
  constructor(from: TimeOffRequestStatus, action: string) {
    super(`Cannot ${action} a time-off request in status ${from}`)
  }
}

export function isValidDaysRequested(daysRequested: number): boolean {
  if (daysRequested <= 0) {
    return false
  }

  const fraction = daysRequested % 1

  return fraction === 0 || Math.abs(fraction) === 0.5
}

export class TimeOffRequest extends Entity<TimeOffRequestProps> {
  get employeeId() {
    return this.props.employeeId
  }

  get locationId() {
    return this.props.locationId
  }

  get startDate() {
    return this.props.startDate
  }

  get endDate() {
    return this.props.endDate
  }

  get daysRequested() {
    return this.props.daysRequested
  }

  get status() {
    return this.props.status
  }

  get createdAt() {
    return this.props.createdAt
  }

  get updatedAt() {
    return this.props.updatedAt
  }

  get decidedAt() {
    return this.props.decidedAt
  }

  get decidedByManagerId() {
    return this.props.decidedByManagerId
  }

  get rejectionReason() {
    return this.props.rejectionReason
  }

  get idempotencyKey() {
    return this.props.idempotencyKey
  }

  get reconciliationNote() {
    return this.props.reconciliationNote
  }

  private touch() {
    this.props.updatedAt = new Date()
  }

  isOwnedBy(employeeId: string): boolean {
    return this.props.employeeId === employeeId
  }

  isReservingBalance(): boolean {
    return (
      this.props.status === TimeOffRequestStatus.PENDING_APPROVAL ||
      this.props.status === TimeOffRequestStatus.PROCESSING
    )
  }

  startProcessing(managerId: string) {
    if (this.props.status !== TimeOffRequestStatus.PENDING_APPROVAL) {
      throw new InvalidTimeOffRequestTransitionError(
        this.props.status,
        'start processing',
      )
    }

    this.props.status = TimeOffRequestStatus.PROCESSING
    this.props.decidedByManagerId = managerId
    this.touch()
  }

  approve() {
    if (this.props.status !== TimeOffRequestStatus.PROCESSING) {
      throw new InvalidTimeOffRequestTransitionError(
        this.props.status,
        'approve',
      )
    }

    this.props.status = TimeOffRequestStatus.APPROVED
    this.props.decidedAt = new Date()
    this.touch()
  }

  rejectForInsufficientBalance(reason: string) {
    if (this.props.status !== TimeOffRequestStatus.PROCESSING) {
      throw new InvalidTimeOffRequestTransitionError(
        this.props.status,
        'reject for insufficient balance',
      )
    }

    this.props.status = TimeOffRequestStatus.REJECTED
    this.props.rejectionReason = reason
    this.props.decidedAt = new Date()
    this.touch()
  }

  markAsReconciling(idempotencyKey: string, note: string) {
    if (this.props.status !== TimeOffRequestStatus.PROCESSING) {
      throw new InvalidTimeOffRequestTransitionError(
        this.props.status,
        'mark as reconciling',
      )
    }

    this.props.status = TimeOffRequestStatus.RECONCILING
    this.props.idempotencyKey = idempotencyKey
    this.props.reconciliationNote = note
    this.touch()
  }

  managerReject(managerId: string, reason: string) {
    if (this.props.status !== TimeOffRequestStatus.PENDING_APPROVAL) {
      throw new InvalidTimeOffRequestTransitionError(
        this.props.status,
        'reject',
      )
    }

    this.props.status = TimeOffRequestStatus.NOT_APPROVED
    this.props.decidedByManagerId = managerId
    this.props.rejectionReason = reason
    this.props.decidedAt = new Date()
    this.touch()
  }

  resolveReconciliation(outcome: 'APPROVED' | 'NOT_APPROVED') {
    if (this.props.status !== TimeOffRequestStatus.RECONCILING) {
      throw new InvalidTimeOffRequestTransitionError(
        this.props.status,
        'resolve reconciliation',
      )
    }

    this.props.status =
      outcome === 'APPROVED'
        ? TimeOffRequestStatus.APPROVED
        : TimeOffRequestStatus.NOT_APPROVED
    this.props.decidedAt = new Date()
    this.touch()
  }

  edit(data: { startDate: Date; endDate: Date; daysRequested: number }) {
    if (
      this.props.status !== TimeOffRequestStatus.REJECTED &&
      this.props.status !== TimeOffRequestStatus.NOT_APPROVED
    ) {
      throw new InvalidTimeOffRequestTransitionError(this.props.status, 'edit')
    }

    this.props.startDate = data.startDate
    this.props.endDate = data.endDate
    this.props.daysRequested = data.daysRequested
    this.props.status = TimeOffRequestStatus.PENDING_APPROVAL
    this.props.rejectionReason = null
    this.props.decidedAt = null
    this.props.decidedByManagerId = null
    this.touch()
  }

  static create(
    props: Optional<TimeOffRequestProps, 'status' | 'createdAt'>,
    id?: UniqueEntityID,
  ) {
    return new TimeOffRequest(
      {
        status: TimeOffRequestStatus.PENDING_APPROVAL,
        createdAt: new Date(),
        ...props,
      },
      id,
    )
  }
}
