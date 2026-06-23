import { Injectable } from '@nestjs/common'
import { Either, right } from '../../../../core/either.js'
import { TimeOffRequestsRepository } from '../repositories/time-off-requests-repository.js'
import { TimeOffRequest } from '../../enterprise/entities/time-off-request.js'

export interface FetchMyTimeOffRequestsUseCaseRequest {
  employeeId: string
}

export type FetchMyTimeOffRequestsUseCaseResponse = Either<
  never,
  { timeOffRequests: TimeOffRequest[] }
>

@Injectable()
export class FetchMyTimeOffRequestsUseCase {
  constructor(
    private readonly timeOffRequestsRepository: TimeOffRequestsRepository,
  ) {}

  async execute({
    employeeId,
  }: FetchMyTimeOffRequestsUseCaseRequest): Promise<FetchMyTimeOffRequestsUseCaseResponse> {
    const timeOffRequests =
      await this.timeOffRequestsRepository.findManyByEmployeeId(employeeId)

    return right({ timeOffRequests })
  }
}
