import { Injectable } from '@nestjs/common'
import { Either, left, right } from '../../../../core/either.js'
import { TimeOffRequestsRepository } from '../repositories/time-off-requests-repository.js'
import { HcmGateway } from '../gateways/hcm-gateway.js'
import {
  TimeOffRequest,
  isValidDaysRequested,
} from '../../enterprise/entities/time-off-request.js'
import { InvalidDaysRequestedError } from './errors/invalid-days-requested-error.js'
import { InvalidDimensionsError } from './errors/invalid-dimensions-error.js'
import { HcmUnavailableError } from './errors/hcm-unavailable-error.js'
import { InsufficientBalanceError } from './errors/insufficient-balance-error.js'

export interface CreateTimeOffRequestUseCaseRequest {
  employeeId: string
  locationId: string
  startDate: Date
  endDate: Date
  daysRequested: number
}

export type CreateTimeOffRequestUseCaseResponse = Either<
  | InvalidDaysRequestedError
  | InvalidDimensionsError
  | HcmUnavailableError
  | InsufficientBalanceError,
  { timeOffRequest: TimeOffRequest }
>

@Injectable()
export class CreateTimeOffRequestUseCase {
  constructor(
    private readonly timeOffRequestsRepository: TimeOffRequestsRepository,
    private readonly hcmGateway: HcmGateway,
  ) {}

  async execute({
    employeeId,
    locationId,
    startDate,
    endDate,
    daysRequested,
  }: CreateTimeOffRequestUseCaseRequest): Promise<CreateTimeOffRequestUseCaseResponse> {
    if (!isValidDaysRequested(daysRequested)) {
      return left(new InvalidDaysRequestedError())
    }

    const balanceLookup = await this.hcmGateway.getBalance(
      employeeId,
      locationId,
    )

    if (balanceLookup.outcome === 'INVALID_DIMENSIONS') {
      return left(new InvalidDimensionsError(employeeId, locationId))
    }

    if (balanceLookup.outcome === 'AMBIGUOUS') {
      return left(new HcmUnavailableError(balanceLookup.reason))
    }

    const reservedDays = await this.timeOffRequestsRepository.sumReservedDays(
      employeeId,
      locationId,
    )
    const availableBalance = balanceLookup.balance - reservedDays

    if (daysRequested > availableBalance) {
      return left(new InsufficientBalanceError(availableBalance, daysRequested))
    }

    const timeOffRequest = TimeOffRequest.create({
      employeeId,
      locationId,
      startDate,
      endDate,
      daysRequested,
    })

    await this.timeOffRequestsRepository.create(timeOffRequest)

    return right({ timeOffRequest })
  }
}
