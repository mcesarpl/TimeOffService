import { UseCaseError } from '../../../../../core/errors/use-case-error.js'

export class InvalidDimensionsError extends Error implements UseCaseError {
  constructor(employeeId: string, locationId: string) {
    super(
      `The HCM does not recognize employeeId "${employeeId}" at locationId "${locationId}"`,
    )
  }
}
