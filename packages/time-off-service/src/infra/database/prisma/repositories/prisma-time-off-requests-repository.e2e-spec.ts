import { Test } from '@nestjs/testing'
import type { INestApplication } from '@nestjs/common'
import { beforeAll, afterAll, describe, expect, it } from 'vitest'
import { AppModule } from '../../../app.module.js'
import { PrismaService } from '../prisma.service.js'
import { TimeOffRequest } from '../../../../domain/time-off/enterprise/entities/time-off-request.js'
import { PrismaTimeOffRequestsRepository } from './prisma-time-off-requests-repository.js'

describe('PrismaTimeOffRequestsRepository (e2e)', () => {
  let app: INestApplication
  let prisma: PrismaService
  let repository: PrismaTimeOffRequestsRepository

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile()

    app = moduleRef.createNestApplication()
    prisma = moduleRef.get(PrismaService)
    repository = new PrismaTimeOffRequestsRepository(prisma)

    await app.init()
  })

  afterAll(async () => {
    await app.close()
  })

  it('persists and retrieves a request', async () => {
    const request = TimeOffRequest.create({
      employeeId: 'employee-1',
      locationId: 'location-1',
      startDate: new Date('2026-01-05'),
      endDate: new Date('2026-01-06'),
      daysRequested: 2,
    })

    await repository.create(request)

    const found = await repository.findById(request.id.toString())

    expect(found).not.toBeNull()
    expect(found?.employeeId).toBe('employee-1')
    expect(found?.daysRequested).toBe(2)
  })

  it('sums reserved days only for PENDING_APPROVAL/PROCESSING requests of the same employee+location', async () => {
    const employeeId = 'employee-2'
    const locationId = 'location-2'

    const pending = TimeOffRequest.create({
      employeeId,
      locationId,
      startDate: new Date('2026-02-01'),
      endDate: new Date('2026-02-02'),
      daysRequested: 3,
    })
    const otherLocation = TimeOffRequest.create({
      employeeId,
      locationId: 'location-other',
      startDate: new Date('2026-02-01'),
      endDate: new Date('2026-02-02'),
      daysRequested: 99,
    })

    await repository.create(pending)
    await repository.create(otherLocation)

    const total = await repository.sumReservedDays(employeeId, locationId)

    expect(total).toBe(3)
  })

  it('startProcessing only succeeds once for concurrent calls on the same request', async () => {
    const request = TimeOffRequest.create({
      employeeId: 'employee-3',
      locationId: 'location-3',
      startDate: new Date('2026-03-01'),
      endDate: new Date('2026-03-02'),
      daysRequested: 1,
    })

    await repository.create(request)

    const [first, second] = await Promise.all([
      repository.startProcessing(request.id.toString(), 'manager-a'),
      repository.startProcessing(request.id.toString(), 'manager-b'),
    ])

    const succeeded = [first, second].filter((result) => result !== null)
    const rejected = [first, second].filter((result) => result === null)

    expect(succeeded).toHaveLength(1)
    expect(rejected).toHaveLength(1)

    const final = await repository.findById(request.id.toString())
    expect(final?.status).toBe('PROCESSING')
  })
})
