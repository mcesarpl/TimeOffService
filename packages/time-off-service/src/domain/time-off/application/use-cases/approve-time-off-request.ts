import { randomUUID } from 'node:crypto'
import { Injectable } from '@nestjs/common'
import { Either, left, right } from '../../../../core/either.js'
import { ResourceNotFoundError } from '../../../../core/errors/resource-not-found-error.js'
import { NotAllowedError } from '../../../../core/errors/not-allowed-error.js'
import { TimeOffRequestsRepository } from '../repositories/time-off-requests-repository.js'
import { HcmGateway } from '../gateways/hcm-gateway.js'
import { TimeOffRequest } from '../../enterprise/entities/time-off-request.js'

export interface ApproveTimeOffRequestUseCaseRequest {
  requestId: string
  managerId: string
}

export type ApproveTimeOffRequestUseCaseResponse = Either<
  ResourceNotFoundError | NotAllowedError,
  { timeOffRequest: TimeOffRequest }
>

@Injectable()
export class ApproveTimeOffRequestUseCase {
  constructor(
    private readonly timeOffRequestsRepository: TimeOffRequestsRepository,
    private readonly hcmGateway: HcmGateway,
  ) {}

  async execute({
    requestId,
    managerId,
  }: ApproveTimeOffRequestUseCaseRequest): Promise<ApproveTimeOffRequestUseCaseResponse> {
    const existing = await this.timeOffRequestsRepository.findById(requestId)

    if (!existing) {
      return left(new ResourceNotFoundError())
    }

    // Atomic guard: only one concurrent approval attempt can move the
    // request out of PENDING_APPROVAL — see TRD.md section 6.3.
    const timeOffRequest = await this.timeOffRequestsRepository.startProcessing(
      requestId,
      managerId,
    )

    if (!timeOffRequest) {
      return left(new NotAllowedError())
    }

    // Pessimistic revalidation: the balance may have changed since
    // creation (TRD.md section 5). Other pending/processing requests for
    // the same employee+location are excluded from "reserved" here since
    // this request itself is now counted as PROCESSING.
    const balanceLookup = await this.hcmGateway.getBalance(
      timeOffRequest.employeeId,
      timeOffRequest.locationId,
    )

    if (
      balanceLookup.outcome === 'INVALID_DIMENSIONS' ||
      balanceLookup.outcome === 'AMBIGUOUS'
    ) {
      const reason =
        balanceLookup.outcome === 'INVALID_DIMENSIONS'
          ? 'HCM reported an invalid employeeId+locationId combination during approval revalidation'
          : `HCM balance lookup was ambiguous: ${balanceLookup.reason}`

      timeOffRequest.markAsReconciling(randomUUID(), reason)
      await this.timeOffRequestsRepository.save(timeOffRequest)

      return right({ timeOffRequest })
    }

    const reservedByOthers =
      (await this.timeOffRequestsRepository.sumReservedDays(
        timeOffRequest.employeeId,
        timeOffRequest.locationId,
      )) - timeOffRequest.daysRequested
    const availableBalance = balanceLookup.balance - reservedByOthers

    if (timeOffRequest.daysRequested > availableBalance) {
      timeOffRequest.rejectForInsufficientBalance(
        `Balance dropped to ${availableBalance} available day(s), ${timeOffRequest.daysRequested} requested`,
      )
      await this.timeOffRequestsRepository.save(timeOffRequest)

      return right({ timeOffRequest })
    }

    const idempotencyKey = randomUUID()
    const debitResult = await this.hcmGateway.debit({
      employeeId: timeOffRequest.employeeId,
      locationId: timeOffRequest.locationId,
      days: timeOffRequest.daysRequested,
      idempotencyKey,
    })

    if (debitResult.outcome === 'SUCCESS') {
      timeOffRequest.approve()
    } else if (debitResult.outcome === 'INSUFFICIENT_BALANCE') {
      timeOffRequest.rejectForInsufficientBalance(
        `HCM reported insufficient balance at debit time: ${debitResult.currentBalance} available`,
      )
    } else {
      const reason =
        debitResult.outcome === 'INVALID_DIMENSIONS'
          ? 'HCM reported an invalid employeeId+locationId combination during debit'
          : `HCM debit was ambiguous: ${debitResult.reason}`

      timeOffRequest.markAsReconciling(idempotencyKey, reason)
    }

    await this.timeOffRequestsRepository.save(timeOffRequest)

    return right({ timeOffRequest })
  }
}
