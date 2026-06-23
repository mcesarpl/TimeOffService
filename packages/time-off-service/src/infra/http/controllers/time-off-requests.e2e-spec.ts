import { randomUUID } from 'node:crypto'
import { Test } from '@nestjs/testing'
import type { INestApplication } from '@nestjs/common'
import { JwtService } from '@nestjs/jwt'
import request from 'supertest'
import axios from 'axios'

describe('Time-off requests (e2e)', () => {
  let app: INestApplication
  let jwtService: JwtService

  beforeAll(async () => {
    // Imported dynamically, after test/setup-e2e.ts has already started the
    // hcm-mock instance and set HCM_MOCK_URL: ConfigModule.forRoot's
    // validation runs synchronously as soon as app.module.ts is imported,
    // so importing it too early would freeze HttpHcmGateway on the
    // default HCM_MOCK_URL instead of the real ephemeral port.
    const { AppModule } = await import('../../app.module.js')

    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile()

    app = moduleRef.createNestApplication()
    jwtService = moduleRef.get(JwtService)

    await app.init()
  })

  afterAll(async () => {
    await app.close()
  })

  function tokenFor(sub: string, role: 'EMPLOYEE' | 'MANAGER' | 'ADMIN') {
    return jwtService.sign({ sub, role })
  }

  async function seedHcmBalance(
    employeeId: string,
    locationId: string,
    balance: number,
  ) {
    await axios.post(`${process.env.HCM_MOCK_URL}/admin/seed-balance`, {
      employeeId,
      locationId,
      balance,
    })
  }

  it('rejects requests without a token', async () => {
    await request(app.getHttpServer())
      .post('/time-off-requests')
      .send({
        locationId: 'location-1',
        startDate: '2026-01-01',
        endDate: '2026-01-02',
        daysRequested: 1,
      })
      .expect(401)
  })

  it('rejects an EMPLOYEE calling a MANAGER-only route', async () => {
    const employeeToken = tokenFor(randomUUID(), 'EMPLOYEE')

    await request(app.getHttpServer())
      .get('/time-off-requests/pending')
      .set('Authorization', `Bearer ${employeeToken}`)
      .expect(403)
  })

  it('runs the golden path: create -> approve -> debited in the HCM', async () => {
    const employeeId = randomUUID()
    const managerId = randomUUID()
    const locationId = 'location-golden-path'
    const employeeToken = tokenFor(employeeId, 'EMPLOYEE')
    const managerToken = tokenFor(managerId, 'MANAGER')

    await seedHcmBalance(employeeId, locationId, 5)

    const createResponse = await request(app.getHttpServer())
      .post('/time-off-requests')
      .set('Authorization', `Bearer ${employeeToken}`)
      .send({
        locationId,
        startDate: '2026-01-01',
        endDate: '2026-01-02',
        daysRequested: 2,
      })
      .expect(201)

    expect(createResponse.body.timeOffRequest.status).toBe('PENDING_APPROVAL')
    const requestId = createResponse.body.timeOffRequest.id

    const pendingList = await request(app.getHttpServer())
      .get('/time-off-requests/pending')
      .set('Authorization', `Bearer ${managerToken}`)
      .expect(200)

    expect(
      pendingList.body.timeOffRequests.some(
        (r: { id: string }) => r.id === requestId,
      ),
    ).toBe(true)

    const approveResponse = await request(app.getHttpServer())
      .post(`/time-off-requests/${requestId}/approve`)
      .set('Authorization', `Bearer ${managerToken}`)
      .expect(201)

    expect(approveResponse.body.timeOffRequest.status).toBe('APPROVED')

    const balanceResponse = await request(app.getHttpServer())
      .get('/time-off-balances/me')
      .query({ locationId })
      .set('Authorization', `Bearer ${employeeToken}`)
      .expect(200)

    expect(balanceResponse.body.balance).toBe(3)

    const myRequests = await request(app.getHttpServer())
      .get('/time-off-requests/me')
      .set('Authorization', `Bearer ${employeeToken}`)
      .expect(200)

    expect(myRequests.body.timeOffRequests).toHaveLength(1)
    expect(myRequests.body.timeOffRequests[0].status).toBe('APPROVED')
  })

  it('returns 409 when there is not enough balance to create a request', async () => {
    const employeeId = randomUUID()
    const locationId = 'location-insufficient'
    const employeeToken = tokenFor(employeeId, 'EMPLOYEE')

    await seedHcmBalance(employeeId, locationId, 1)

    await request(app.getHttpServer())
      .post('/time-off-requests')
      .set('Authorization', `Bearer ${employeeToken}`)
      .send({
        locationId,
        startDate: '2026-01-01',
        endDate: '2026-01-03',
        daysRequested: 3,
      })
      .expect(409)
  })

  it('rejects manually, then allows the employee to edit and resubmit', async () => {
    const employeeId = randomUUID()
    const managerId = randomUUID()
    const locationId = 'location-edit-flow'
    const employeeToken = tokenFor(employeeId, 'EMPLOYEE')
    const managerToken = tokenFor(managerId, 'MANAGER')

    await seedHcmBalance(employeeId, locationId, 5)

    const createResponse = await request(app.getHttpServer())
      .post('/time-off-requests')
      .set('Authorization', `Bearer ${employeeToken}`)
      .send({
        locationId,
        startDate: '2026-01-01',
        endDate: '2026-01-02',
        daysRequested: 2,
      })
      .expect(201)
    const requestId = createResponse.body.timeOffRequest.id

    const rejectResponse = await request(app.getHttpServer())
      .post(`/time-off-requests/${requestId}/reject`)
      .set('Authorization', `Bearer ${managerToken}`)
      .send({ reason: 'team is short-staffed that week' })
      .expect(201)

    expect(rejectResponse.body.timeOffRequest.status).toBe('NOT_APPROVED')

    const editResponse = await request(app.getHttpServer())
      .put(`/time-off-requests/${requestId}`)
      .set('Authorization', `Bearer ${employeeToken}`)
      .send({
        startDate: '2026-03-01',
        endDate: '2026-03-02',
        daysRequested: 1,
      })
      .expect(200)

    expect(editResponse.body.timeOffRequest.status).toBe('PENDING_APPROVAL')
    expect(editResponse.body.timeOffRequest.daysRequested).toBe(1)
  })

  it('rejects a second concurrent approval attempt on the same request', async () => {
    const employeeId = randomUUID()
    const managerId = randomUUID()
    const locationId = 'location-concurrency'
    const employeeToken = tokenFor(employeeId, 'EMPLOYEE')
    const managerToken = tokenFor(managerId, 'MANAGER')

    await seedHcmBalance(employeeId, locationId, 5)

    const createResponse = await request(app.getHttpServer())
      .post('/time-off-requests')
      .set('Authorization', `Bearer ${employeeToken}`)
      .send({
        locationId,
        startDate: '2026-01-01',
        endDate: '2026-01-02',
        daysRequested: 2,
      })
      .expect(201)
    const requestId = createResponse.body.timeOffRequest.id

    const [first, second] = await Promise.all([
      request(app.getHttpServer())
        .post(`/time-off-requests/${requestId}/approve`)
        .set('Authorization', `Bearer ${managerToken}`),
      request(app.getHttpServer())
        .post(`/time-off-requests/${requestId}/approve`)
        .set('Authorization', `Bearer ${managerToken}`),
    ])

    const statuses = [first.status, second.status].sort()
    expect(statuses).toEqual([201, 403])
  })
})
