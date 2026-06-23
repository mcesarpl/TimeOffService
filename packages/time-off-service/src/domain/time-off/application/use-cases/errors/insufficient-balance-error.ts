import { UseCaseError } from '../../../../../core/errors/use-case-error.js'

export class InsufficientBalanceError extends Error implements UseCaseError {
  constructor(available: number, requested: number) {
    super(
      `Insufficient balance: ${available} day(s) available, ${requested} requested`,
    )
  }
}
