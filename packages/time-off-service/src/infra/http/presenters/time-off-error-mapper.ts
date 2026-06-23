import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
  ServiceUnavailableException,
  UnprocessableEntityException,
} from '@nestjs/common'
import { ResourceNotFoundError } from '../../../core/errors/resource-not-found-error.js'
import { NotAllowedError } from '../../../core/errors/not-allowed-error.js'
import { InvalidDaysRequestedError } from '../../../domain/time-off/application/use-cases/errors/invalid-days-requested-error.js'
import { RequestNotEditableError } from '../../../domain/time-off/application/use-cases/errors/request-not-editable-error.js'
import { InvalidDimensionsError } from '../../../domain/time-off/application/use-cases/errors/invalid-dimensions-error.js'
import { HcmUnavailableError } from '../../../domain/time-off/application/use-cases/errors/hcm-unavailable-error.js'
import { InsufficientBalanceError } from '../../../domain/time-off/application/use-cases/errors/insufficient-balance-error.js'

/** Maps a use-case error (left side of an Either) to the corresponding
 * Nest HTTP exception, so every controller handles errors the same way. */
export function mapTimeOffErrorToHttpException(error: Error): Error {
  switch (error.constructor) {
    case ResourceNotFoundError:
      return new NotFoundException(error.message)
    case NotAllowedError:
    case RequestNotEditableError:
      return new ForbiddenException(error.message)
    case InvalidDaysRequestedError:
      return new BadRequestException(error.message)
    case InvalidDimensionsError:
      return new UnprocessableEntityException(error.message)
    case InsufficientBalanceError:
      return new ConflictException(error.message)
    case HcmUnavailableError:
      return new ServiceUnavailableException(error.message)
    default:
      return error
  }
}
