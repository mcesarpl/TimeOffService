import { Controller, Get, Query, UseGuards } from '@nestjs/common'
import { z } from 'zod'
import { JwtAuthGuard } from '../../auth/jwt-auth.guard.js'
import { RolesGuard } from '../../auth/roles.guard.js'
import { Roles } from '../../auth/roles.decorator.js'
import { CurrentUser } from '../../auth/current-user-decorator.js'
import type { UserPayload } from '../../auth/jwt.strategy.js'
import { ZodValidationPipe } from '../pipes/zod-validation-pipe.js'
import { FetchLiveBalanceUseCase } from '../../../domain/time-off/application/use-cases/fetch-live-balance.js'
import { mapTimeOffErrorToHttpException } from '../presenters/time-off-error-mapper.js'

const fetchLiveBalanceQuerySchema = z.object({
  locationId: z.string().min(1),
})

type FetchLiveBalanceQuery = z.infer<typeof fetchLiveBalanceQuerySchema>

const queryValidationPipe = new ZodValidationPipe(fetchLiveBalanceQuerySchema)

@Controller('/time-off-balances/me')
@UseGuards(JwtAuthGuard, RolesGuard)
export class FetchLiveBalanceController {
  constructor(private readonly fetchLiveBalance: FetchLiveBalanceUseCase) {}

  @Get()
  @Roles('EMPLOYEE')
  async handle(
    @Query(queryValidationPipe) query: FetchLiveBalanceQuery,
    @CurrentUser() user: UserPayload,
  ) {
    const result = await this.fetchLiveBalance.execute({
      employeeId: user.sub,
      locationId: query.locationId,
    })

    if (result.isLeft()) {
      throw mapTimeOffErrorToHttpException(result.value)
    }

    return result.value
  }
}
