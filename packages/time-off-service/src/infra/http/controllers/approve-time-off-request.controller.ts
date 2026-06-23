import { Controller, Param, Post, UseGuards } from '@nestjs/common'
import { JwtAuthGuard } from '../../auth/jwt-auth.guard.js'
import { RolesGuard } from '../../auth/roles.guard.js'
import { Roles } from '../../auth/roles.decorator.js'
import { CurrentUser } from '../../auth/current-user-decorator.js'
import type { UserPayload } from '../../auth/jwt.strategy.js'
import { ApproveTimeOffRequestUseCase } from '../../../domain/time-off/application/use-cases/approve-time-off-request.js'
import { TimeOffRequestPresenter } from '../presenters/time-off-request-presenter.js'
import { mapTimeOffErrorToHttpException } from '../presenters/time-off-error-mapper.js'

@Controller('/time-off-requests/:id/approve')
@UseGuards(JwtAuthGuard, RolesGuard)
export class ApproveTimeOffRequestController {
  constructor(
    private readonly approveTimeOffRequest: ApproveTimeOffRequestUseCase,
  ) {}

  @Post()
  @Roles('MANAGER')
  async handle(@Param('id') id: string, @CurrentUser() user: UserPayload) {
    const result = await this.approveTimeOffRequest.execute({
      requestId: id,
      managerId: user.sub,
    })

    if (result.isLeft()) {
      throw mapTimeOffErrorToHttpException(result.value)
    }

    return {
      timeOffRequest: TimeOffRequestPresenter.toHTTP(
        result.value.timeOffRequest,
      ),
    }
  }
}
