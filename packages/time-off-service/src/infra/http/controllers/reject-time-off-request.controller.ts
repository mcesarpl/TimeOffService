import { Body, Controller, Param, Post, UseGuards } from '@nestjs/common'
import { z } from 'zod'
import { JwtAuthGuard } from '../../auth/jwt-auth.guard.js'
import { RolesGuard } from '../../auth/roles.guard.js'
import { Roles } from '../../auth/roles.decorator.js'
import { CurrentUser } from '../../auth/current-user-decorator.js'
import type { UserPayload } from '../../auth/jwt.strategy.js'
import { ZodValidationPipe } from '../pipes/zod-validation-pipe.js'
import { RejectTimeOffRequestUseCase } from '../../../domain/time-off/application/use-cases/reject-time-off-request.js'
import { TimeOffRequestPresenter } from '../presenters/time-off-request-presenter.js'
import { mapTimeOffErrorToHttpException } from '../presenters/time-off-error-mapper.js'

const rejectTimeOffRequestBodySchema = z.object({
  reason: z.string().min(1),
})

type RejectTimeOffRequestBody = z.infer<typeof rejectTimeOffRequestBodySchema>

const bodyValidationPipe = new ZodValidationPipe(rejectTimeOffRequestBodySchema)

@Controller('/time-off-requests/:id/reject')
@UseGuards(JwtAuthGuard, RolesGuard)
export class RejectTimeOffRequestController {
  constructor(
    private readonly rejectTimeOffRequest: RejectTimeOffRequestUseCase,
  ) {}

  @Post()
  @Roles('MANAGER')
  async handle(
    @Param('id') id: string,
    @Body(bodyValidationPipe) body: RejectTimeOffRequestBody,
    @CurrentUser() user: UserPayload,
  ) {
    const result = await this.rejectTimeOffRequest.execute({
      requestId: id,
      managerId: user.sub,
      reason: body.reason,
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
