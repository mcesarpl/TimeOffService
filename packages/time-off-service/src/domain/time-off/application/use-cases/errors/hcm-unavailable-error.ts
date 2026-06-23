import { UseCaseError } from '../../../../../core/errors/use-case-error.js'

/**
 * Raised whenever the HCM returns a response we cannot interpret with
 * confidence (timeout, malformed payload, unexpected status). Per
 * TRD.md section 6.1, this is never treated as a success.
 */
export class HcmUnavailableError extends Error implements UseCaseError {
  constructor(reason: string) {
    super(`HCM response could not be trusted: ${reason}`)
  }
}
