import { Injectable } from '@nestjs/common'
import { Either, left, right } from '../../../../core/either.js'
import { ResourceNotFoundError } from '../../../../core/errors/resource-not-found-error.js'
import { NotAllowedError } from '../../../../core/errors/not-allowed-error.js'
import { TimeOffRequestsRepository } from '../repositories/time-off-requests-repository.js'
import {
  TimeOffRequest,
  TimeOffRequestStatus,
  isValidDaysRequested,
} from '../../enterprise/entities/time-off-request.js'
import { InvalidDaysRequestedError } from './errors/invalid-days-requested-error.js'
import { RequestNotEditableError } from './errors/request-not-editable-error.js'

export interface EditTimeOffRequestUseCaseRequest {
  requestId: string
  employeeId: string
  startDate: Date
  endDate: Date
  daysRequested: number
}

export type EditTimeOffRequestUseCaseResponse = Either<
  | ResourceNotFoundError
  | NotAllowedError
  | InvalidDaysRequestedError
  | RequestNotEditableError,
  { timeOffRequest: TimeOffRequest }
>

@Injectable()
export class EditTimeOffRequestUseCase {
  constructor(
    private readonly timeOffRequestsRepository: TimeOffRequestsRepository,
  ) {}

  async execute({
    requestId,
    employeeId,
    startDate,
    endDate,
    daysRequested,
  }: EditTimeOffRequestUseCaseRequest): Promise<EditTimeOffRequestUseCaseResponse> {
    if (!isValidDaysRequested(daysRequested)) {
      return left(new InvalidDaysRequestedError())
    }

    const timeOffRequest =
      await this.timeOffRequestsRepository.findById(requestId)

    if (!timeOffRequest) {
      return left(new ResourceNotFoundError())
    }

    if (!timeOffRequest.isOwnedBy(employeeId)) {
      return left(new NotAllowedError())
    }

    if (
      timeOffRequest.status !== TimeOffRequestStatus.REJECTED &&
      timeOffRequest.status !== TimeOffRequestStatus.NOT_APPROVED
    ) {
      return left(new RequestNotEditableError())
    }

    timeOffRequest.edit({ startDate, endDate, daysRequested })

    await this.timeOffRequestsRepository.save(timeOffRequest)

    return right({ timeOffRequest })
  }
}
