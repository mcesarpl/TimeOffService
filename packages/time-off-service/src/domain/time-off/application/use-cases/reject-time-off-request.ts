import { Injectable } from '@nestjs/common'
import { Either, left, right } from '../../../../core/either.js'
import { ResourceNotFoundError } from '../../../../core/errors/resource-not-found-error.js'
import { NotAllowedError } from '../../../../core/errors/not-allowed-error.js'
import { TimeOffRequestsRepository } from '../repositories/time-off-requests-repository.js'
import {
  TimeOffRequest,
  TimeOffRequestStatus,
} from '../../enterprise/entities/time-off-request.js'

export interface RejectTimeOffRequestUseCaseRequest {
  requestId: string
  managerId: string
  reason: string
}

export type RejectTimeOffRequestUseCaseResponse = Either<
  ResourceNotFoundError | NotAllowedError,
  { timeOffRequest: TimeOffRequest }
>

@Injectable()
export class RejectTimeOffRequestUseCase {
  constructor(
    private readonly timeOffRequestsRepository: TimeOffRequestsRepository,
  ) {}

  async execute({
    requestId,
    managerId,
    reason,
  }: RejectTimeOffRequestUseCaseRequest): Promise<RejectTimeOffRequestUseCaseResponse> {
    const timeOffRequest =
      await this.timeOffRequestsRepository.findById(requestId)

    if (!timeOffRequest) {
      return left(new ResourceNotFoundError())
    }

    if (timeOffRequest.status !== TimeOffRequestStatus.PENDING_APPROVAL) {
      return left(new NotAllowedError())
    }

    timeOffRequest.managerReject(managerId, reason)

    await this.timeOffRequestsRepository.save(timeOffRequest)

    return right({ timeOffRequest })
  }
}
