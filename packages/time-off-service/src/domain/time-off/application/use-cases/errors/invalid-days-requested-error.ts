import { UseCaseError } from '../../../../../core/errors/use-case-error.js'

export class InvalidDaysRequestedError extends Error implements UseCaseError {
  constructor() {
    super('daysRequested must be a positive integer, or exactly N.5')
  }
}
