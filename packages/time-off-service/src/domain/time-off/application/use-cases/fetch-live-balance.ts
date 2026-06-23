import { Injectable } from '@nestjs/common'
import { Either, left, right } from '../../../../core/either.js'
import { HcmGateway } from '../gateways/hcm-gateway.js'
import { InvalidDimensionsError } from './errors/invalid-dimensions-error.js'
import { HcmUnavailableError } from './errors/hcm-unavailable-error.js'

export interface FetchLiveBalanceUseCaseRequest {
  employeeId: string
  locationId: string
}

export type FetchLiveBalanceUseCaseResponse = Either<
  InvalidDimensionsError | HcmUnavailableError,
  { balance: number; asOf: Date }
>

@Injectable()
export class FetchLiveBalanceUseCase {
  constructor(private readonly hcmGateway: HcmGateway) {}

  async execute({
    employeeId,
    locationId,
  }: FetchLiveBalanceUseCaseRequest): Promise<FetchLiveBalanceUseCaseResponse> {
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

    return right({
      balance: balanceLookup.balance,
      asOf: balanceLookup.asOf,
    })
  }
}
