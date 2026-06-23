import { UseCaseError } from '../../../../../core/errors/use-case-error.js'

export class RequestNotEditableError extends Error implements UseCaseError {
  constructor() {
    super('Only requests in REJECTED or NOT_APPROVED can be edited')
  }
}
