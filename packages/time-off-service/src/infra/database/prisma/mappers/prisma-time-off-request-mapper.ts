import type {
  Prisma,
  TimeOffRequest as PrismaTimeOffRequest,
} from '@prisma/client'
import { UniqueEntityID } from '../../../../core/entities/unique-entity-id.js'
import {
  TimeOffRequest,
  TimeOffRequestStatus,
} from '../../../../domain/time-off/enterprise/entities/time-off-request.js'

export class PrismaTimeOffRequestMapper {
  static toDomain(raw: PrismaTimeOffRequest): TimeOffRequest {
    return TimeOffRequest.create(
      {
        employeeId: raw.employeeId,
        locationId: raw.locationId,
        startDate: raw.startDate,
        endDate: raw.endDate,
        daysRequested: raw.daysRequested,
        status: raw.status as TimeOffRequestStatus,
        createdAt: raw.createdAt,
        updatedAt: raw.updatedAt,
        decidedAt: raw.decidedAt,
        decidedByManagerId: raw.decidedByManagerId,
        rejectionReason: raw.rejectionReason,
        idempotencyKey: raw.idempotencyKey,
        reconciliationNote: raw.reconciliationNote,
      },
      new UniqueEntityID(raw.id),
    )
  }

  static toPrisma(
    request: TimeOffRequest,
  ): Prisma.TimeOffRequestUncheckedCreateInput {
    return {
      id: request.id.toString(),
      employeeId: request.employeeId,
      locationId: request.locationId,
      startDate: request.startDate,
      endDate: request.endDate,
      daysRequested: request.daysRequested,
      status: request.status,
      createdAt: request.createdAt,
      updatedAt: request.updatedAt,
      decidedAt: request.decidedAt,
      decidedByManagerId: request.decidedByManagerId,
      rejectionReason: request.rejectionReason,
      idempotencyKey: request.idempotencyKey,
      reconciliationNote: request.reconciliationNote,
    }
  }
}
