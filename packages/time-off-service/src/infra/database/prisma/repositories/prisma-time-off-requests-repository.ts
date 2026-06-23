import { Injectable } from '@nestjs/common'
import { TimeOffRequestsRepository } from '../../../../domain/time-off/application/repositories/time-off-requests-repository.js'
import { TimeOffRequest } from '../../../../domain/time-off/enterprise/entities/time-off-request.js'
import { PrismaService } from '../prisma.service.js'
import { PrismaTimeOffRequestMapper } from '../mappers/prisma-time-off-request-mapper.js'

@Injectable()
export class PrismaTimeOffRequestsRepository extends TimeOffRequestsRepository {
  constructor(private readonly prisma: PrismaService) {
    super()
  }

  async create(request: TimeOffRequest): Promise<void> {
    await this.prisma.timeOffRequest.create({
      data: PrismaTimeOffRequestMapper.toPrisma(request),
    })
  }

  async save(request: TimeOffRequest): Promise<void> {
    await this.prisma.timeOffRequest.update({
      where: { id: request.id.toString() },
      data: PrismaTimeOffRequestMapper.toPrisma(request),
    })
  }

  async findById(id: string): Promise<TimeOffRequest | null> {
    const request = await this.prisma.timeOffRequest.findUnique({
      where: { id },
    })

    if (!request) {
      return null
    }

    return PrismaTimeOffRequestMapper.toDomain(request)
  }

  async findManyPendingOrReconciling(): Promise<TimeOffRequest[]> {
    const requests = await this.prisma.timeOffRequest.findMany({
      where: { status: { in: ['PENDING_APPROVAL', 'RECONCILING'] } },
      orderBy: { createdAt: 'asc' },
    })

    return requests.map(PrismaTimeOffRequestMapper.toDomain)
  }

  async findManyByEmployeeId(employeeId: string): Promise<TimeOffRequest[]> {
    const requests = await this.prisma.timeOffRequest.findMany({
      where: { employeeId },
      orderBy: { createdAt: 'desc' },
    })

    return requests.map(PrismaTimeOffRequestMapper.toDomain)
  }

  async sumReservedDays(
    employeeId: string,
    locationId: string,
  ): Promise<number> {
    const result = await this.prisma.timeOffRequest.aggregate({
      where: {
        employeeId,
        locationId,
        status: { in: ['PENDING_APPROVAL', 'PROCESSING'] },
      },
      _sum: { daysRequested: true },
    })

    return result._sum.daysRequested ?? 0
  }

  async startProcessing(
    id: string,
    managerId: string,
  ): Promise<TimeOffRequest | null> {
    const { count } = await this.prisma.timeOffRequest.updateMany({
      where: { id, status: 'PENDING_APPROVAL' },
      data: { status: 'PROCESSING', decidedByManagerId: managerId },
    })

    if (count === 0) {
      return null
    }

    return this.findById(id)
  }
}
