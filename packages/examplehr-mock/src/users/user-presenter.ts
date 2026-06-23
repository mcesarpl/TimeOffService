import type { StoredUser } from './users.service.js'

export class UserPresenter {
  static toHTTP(user: StoredUser) {
    return {
      id: user.id,
      name: user.name,
      email: user.email,
      role: user.role,
    }
  }
}
