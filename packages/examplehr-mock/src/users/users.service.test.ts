import { beforeEach, describe, expect, it } from 'vitest'
import { ConflictException } from '@nestjs/common'
import { UsersService } from './users.service.js'

let usersService: UsersService

beforeEach(() => {
  usersService = new UsersService()
})

describe('UsersService', () => {
  it('creates a user and hashes the password', async () => {
    const user = await usersService.create({
      name: 'Ada Lovelace',
      email: 'ada@example.com',
      password: 'super-secret',
      role: 'EMPLOYEE',
    })

    expect(user.id).toBeTruthy()
    expect(user.passwordHash).not.toBe('super-secret')
  })

  it('rejects creating a second user with the same email', async () => {
    await usersService.create({
      name: 'Ada Lovelace',
      email: 'ada@example.com',
      password: 'super-secret',
      role: 'EMPLOYEE',
    })

    await expect(
      usersService.create({
        name: 'Someone Else',
        email: 'ada@example.com',
        password: 'another-secret',
        role: 'MANAGER',
      }),
    ).rejects.toBeInstanceOf(ConflictException)
  })

  it('finds a user by id and by email', async () => {
    const user = await usersService.create({
      name: 'Ada Lovelace',
      email: 'ada@example.com',
      password: 'super-secret',
      role: 'EMPLOYEE',
    })

    expect(usersService.findById(user.id)?.email).toBe('ada@example.com')
    expect(usersService.findByEmail('ada@example.com')?.id).toBe(user.id)
    expect(usersService.findById('unknown-id')).toBeUndefined()
  })
})
