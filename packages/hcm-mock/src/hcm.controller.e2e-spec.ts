import { Test } from '@nestjs/testing'
import type { INestApplication } from '@nestjs/common'
import request from 'supertest'
import { AppModule } from './app.module.js'

describe('HcmController (e2e)', () => {
  let app: INestApplication

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile()

    app = moduleRef.createNestApplication()
    await app.init()
  })

  afterAll(async () => {
    await app.close()
  })

  it('seeds a balance and reads it back', async () => {
    await request(app.getHttpServer())
      .post('/admin/seed-balance')
      .send({ employeeId: 'employee-1', locationId: 'location-1', balance: 10 })
      .expect(204)

    const response = await request(app.getHttpServer())
      .get('/balances')
      .query({ employeeId: 'employee-1', locationId: 'location-1' })
      .expect(200)

    expect(response.body.balance).toBe(10)
  })

  it('returns 404 for an unseeded combination', async () => {
    await request(app.getHttpServer())
      .get('/balances')
      .query({ employeeId: 'unknown', locationId: 'unknown' })
      .expect(404)
  })

  it('debits successfully and is idempotent', async () => {
    await request(app.getHttpServer())
      .post('/admin/seed-balance')
      .send({ employeeId: 'employee-2', locationId: 'location-1', balance: 10 })
      .expect(204)

    const first = await request(app.getHttpServer())
      .post('/debits')
      .send({
        employeeId: 'employee-2',
        locationId: 'location-1',
        days: 4,
        idempotencyKey: 'idem-1',
      })
      .expect(200)

    expect(first.body).toMatchObject({ status: 'SUCCESS', balanceAfter: 6 })

    const replay = await request(app.getHttpServer())
      .post('/debits')
      .send({
        employeeId: 'employee-2',
        locationId: 'location-1',
        days: 4,
        idempotencyKey: 'idem-1',
      })
      .expect(200)

    expect(replay.body).toEqual(first.body)

    const balance = await request(app.getHttpServer())
      .get('/balances')
      .query({ employeeId: 'employee-2', locationId: 'location-1' })
      .expect(200)

    expect(balance.body.balance).toBe(6)
  })

  it('returns 409 with INSUFFICIENT_BALANCE', async () => {
    await request(app.getHttpServer())
      .post('/admin/seed-balance')
      .send({ employeeId: 'employee-3', locationId: 'location-1', balance: 1 })
      .expect(204)

    const response = await request(app.getHttpServer())
      .post('/debits')
      .send({
        employeeId: 'employee-3',
        locationId: 'location-1',
        days: 4,
        idempotencyKey: 'idem-insufficient',
      })
      .expect(409)

    expect(response.body).toMatchObject({
      status: 'INSUFFICIENT_BALANCE',
      currentBalance: 1,
    })
  })

  it('reports transaction status by idempotencyKey', async () => {
    await request(app.getHttpServer())
      .post('/admin/seed-balance')
      .send({ employeeId: 'employee-4', locationId: 'location-1', balance: 10 })
      .expect(204)

    await request(app.getHttpServer())
      .post('/debits')
      .send({
        employeeId: 'employee-4',
        locationId: 'location-1',
        days: 4,
        idempotencyKey: 'idem-tx',
      })
      .expect(200)

    const response = await request(app.getHttpServer())
      .get('/transactions/idem-tx')
      .expect(200)

    expect(response.body).toMatchObject({
      status: 'PROCESSED',
      balanceAfter: 6,
    })

    await request(app.getHttpServer())
      .get('/transactions/unknown-key')
      .expect(404)
  })

  it('applies a bonus on top of the existing balance', async () => {
    await request(app.getHttpServer())
      .post('/admin/seed-balance')
      .send({ employeeId: 'employee-5', locationId: 'location-1', balance: 10 })
      .expect(204)

    await request(app.getHttpServer())
      .post('/admin/apply-bonus')
      .send({ employeeId: 'employee-5', locationId: 'location-1', days: 3 })
      .expect(204)

    const response = await request(app.getHttpServer())
      .get('/balances')
      .query({ employeeId: 'employee-5', locationId: 'location-1' })
      .expect(200)

    expect(response.body.balance).toBe(13)
  })
})
