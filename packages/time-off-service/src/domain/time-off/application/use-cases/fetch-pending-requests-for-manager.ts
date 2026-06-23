import { Injectable } from '@nestjs/common'
import { Either, right } from '../../../../core/either.js'
import { TimeOffRequestsRepository } from '../repositories/time-off-requests-repository.js'
import { TimeOffRequest } from '../../enterprise/entities/time-off-request.js'

export type FetchPendingRequestsForManagerUseCaseResponse = Either<
  never,
  { timeOffRequests: TimeOffRequest[] }
>

@Injectable()
export class FetchPendingRequestsForManagerUseCase {
  constructor(
    private readonly timeOffRequestsRepository: TimeOffRequestsRepository,
  ) {}

  async execute(): Promise<FetchPendingRequestsForManagerUseCaseResponse> {
    const timeOffRequests =
      await this.timeOffRequestsRepository.findManyPendingOrReconciling()

    return right({ timeOffRequests })
  }
}
