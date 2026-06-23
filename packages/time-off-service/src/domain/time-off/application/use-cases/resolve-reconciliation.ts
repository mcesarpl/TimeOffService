import { Injectable } from '@nestjs/common'
import { Either, left, right } from '../../../../core/either.js'
import { ResourceNotFoundError } from '../../../../core/errors/resource-not-found-error.js'
import { NotAllowedError } from '../../../../core/errors/not-allowed-error.js'
import { TimeOffRequestsRepository } from '../repositories/time-off-requests-repository.js'
import {
  TimeOffRequest,
  TimeOffRequestStatus,
} from '../../enterprise/entities/time-off-request.js'

export interface ResolveReconciliationUseCaseRequest {
  requestId: string
  outcome: 'APPROVED' | 'NOT_APPROVED'
}

export type ResolveReconciliationUseCaseResponse = Either<
  ResourceNotFoundError | NotAllowedError,
  { timeOffRequest: TimeOffRequest }
>

@Injectable()
export class ResolveReconciliationUseCase {
  constructor(
    private readonly timeOffRequestsRepository: TimeOffRequestsRepository,
  ) {}

  async execute({
    requestId,
    outcome,
  }: ResolveReconciliationUseCaseRequest): Promise<ResolveReconciliationUseCaseResponse> {
    const timeOffRequest =
      await this.timeOffRequestsRepository.findById(requestId)

    if (!timeOffRequest) {
      return left(new ResourceNotFoundError())
    }

    if (timeOffRequest.status !== TimeOffRequestStatus.RECONCILING) {
      return left(new NotAllowedError())
    }

    timeOffRequest.resolveReconciliation(outcome)

    await this.timeOffRequestsRepository.save(timeOffRequest)

    return right({ timeOffRequest })
  }
}
