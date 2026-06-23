import { randomUUID } from 'node:crypto'
import { ConflictException, Injectable } from '@nestjs/common'
import { hash } from 'bcryptjs'
import type { UserRole } from '../auth/jwt.strategy.js'

export interface StoredUser {
  id: string
  name: string
  email: string
  passwordHash: string
  role: UserRole
}

/**
 * In-memory user store. This is a mock of ExampleHR's own identity service
 * (TRD.md section 8.3) — persistence across restarts is not a goal here,
 * it only needs to behave consistently for the lifetime of a test run or
 * local demo.
 */
@Injectable()
export class UsersService {
  private usersById = new Map<string, StoredUser>()
  private usersByEmail = new Map<string, StoredUser>()

  async create(data: {
    name: string
    email: string
    password: string
    role: UserRole
  }): Promise<StoredUser> {
    if (this.usersByEmail.has(data.email)) {
      throw new ConflictException('A user with this email already exists')
    }

    const user: StoredUser = {
      id: randomUUID(),
      name: data.name,
      email: data.email,
      passwordHash: await hash(data.password, 8),
      role: data.role,
    }

    this.usersById.set(user.id, user)
    this.usersByEmail.set(user.email, user)

    return user
  }

  findById(id: string): StoredUser | undefined {
    return this.usersById.get(id)
  }

  findByEmail(email: string): StoredUser | undefined {
    return this.usersByEmail.get(email)
  }
}
