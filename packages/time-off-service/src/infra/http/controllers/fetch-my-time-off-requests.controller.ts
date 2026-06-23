import { Controller, Get, UseGuards } from '@nestjs/common'
import { JwtAuthGuard } from '../../auth/jwt-auth.guard.js'
import { RolesGuard } from '../../auth/roles.guard.js'
import { Roles } from '../../auth/roles.decorator.js'
import { CurrentUser } from '../../auth/current-user-decorator.js'
import type { UserPayload } from '../../auth/jwt.strategy.js'
import { FetchMyTimeOffRequestsUseCase } from '../../../domain/time-off/application/use-cases/fetch-my-time-off-requests.js'
import { TimeOffRequestPresenter } from '../presenters/time-off-request-presenter.js'

@Controller('/time-off-requests/me')
@UseGuards(JwtAuthGuard, RolesGuard)
export class FetchMyTimeOffRequestsController {
  constructor(
    private readonly fetchMyTimeOffRequests: FetchMyTimeOffRequestsUseCase,
  ) {}

  @Get()
  @Roles('EMPLOYEE')
  async handle(@CurrentUser() user: UserPayload) {
    const result = await this.fetchMyTimeOffRequests.execute({
      employeeId: user.sub,
    })

    return {
      timeOffRequests: result.value.timeOffRequests.map(
        TimeOffRequestPresenter.toHTTP,
      ),
    }
  }
}
