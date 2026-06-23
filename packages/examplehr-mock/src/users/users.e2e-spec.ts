import { Test } from '@nestjs/testing'
import type { INestApplication } from '@nestjs/common'
import request from 'supertest'
import { AppModule } from '../app.module.js'

describe('Users & sessions (e2e)', () => {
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

  async function createUser(overrides: {
    email: string
    role: 'EMPLOYEE' | 'MANAGER' | 'ADMIN'
  }) {
    const response = await request(app.getHttpServer())
      .post('/users')
      .send({
        name: 'Test User',
        email: overrides.email,
        password: 'super-secret',
        role: overrides.role,
      })
      .expect(201)

    return response.body.user
  }

  async function login(email: string) {
    const response = await request(app.getHttpServer())
      .post('/sessions')
      .send({ email, password: 'super-secret' })
      .expect(201)

    return response.body.accessToken as string
  }

  it('creates a user without leaking the password', async () => {
    const user = await createUser({
      email: 'create-flow@example.com',
      role: 'EMPLOYEE',
    })

    expect(user.password).toBeUndefined()
    expect(user.passwordHash).toBeUndefined()
    expect(user.email).toBe('create-flow@example.com')
  })

  it('rejects creating two users with the same email', async () => {
    await createUser({ email: 'duplicate@example.com', role: 'EMPLOYEE' })

    await request(app.getHttpServer())
      .post('/users')
      .send({
        name: 'Another User',
        email: 'duplicate@example.com',
        password: 'super-secret',
        role: 'EMPLOYEE',
      })
      .expect(409)
  })

  it('logs in and receives a JWT that carries sub + role', async () => {
    const user = await createUser({
      email: 'login-flow@example.com',
      role: 'MANAGER',
    })

    const accessToken = await login('login-flow@example.com')
    expect(accessToken).toBeTruthy()

    const payload = JSON.parse(
      Buffer.from(accessToken.split('.')[1], 'base64').toString(),
    )
    expect(payload.sub).toBe(user.id)
    expect(payload.role).toBe('MANAGER')
  })

  it('rejects login with wrong credentials', async () => {
    await createUser({ email: 'wrong-pass@example.com', role: 'EMPLOYEE' })

    await request(app.getHttpServer())
      .post('/sessions')
      .send({ email: 'wrong-pass@example.com', password: 'incorrect' })
      .expect(401)
  })

  it('allows a user to look up their own data', async () => {
    const user = await createUser({
      email: 'self-lookup@example.com',
      role: 'EMPLOYEE',
    })
    const token = await login('self-lookup@example.com')

    await request(app.getHttpServer())
      .get(`/users/${user.id}`)
      .set('Authorization', `Bearer ${token}`)
      .expect(200)
  })

  it('forbids a regular employee from looking up someone else', async () => {
    const employee = await createUser({
      email: 'employee-lookup@example.com',
      role: 'EMPLOYEE',
    })
    const other = await createUser({
      email: 'other-employee@example.com',
      role: 'EMPLOYEE',
    })
    const employeeToken = await login('employee-lookup@example.com')

    await request(app.getHttpServer())
      .get(`/users/${other.id}`)
      .set('Authorization', `Bearer ${employeeToken}`)
      .expect(403)

    expect(employee.id).not.toBe(other.id)
  })

  it('allows a MANAGER to look up any user', async () => {
    const employee = await createUser({
      email: 'managed-employee@example.com',
      role: 'EMPLOYEE',
    })
    await createUser({ email: 'the-manager@example.com', role: 'MANAGER' })
    const managerToken = await login('the-manager@example.com')

    await request(app.getHttpServer())
      .get(`/users/${employee.id}`)
      .set('Authorization', `Bearer ${managerToken}`)
      .expect(200)
  })

  it('requires authentication to look up a user', async () => {
    const user = await createUser({
      email: 'no-auth@example.com',
      role: 'EMPLOYEE',
    })

    await request(app.getHttpServer()).get(`/users/${user.id}`).expect(401)
  })
})
