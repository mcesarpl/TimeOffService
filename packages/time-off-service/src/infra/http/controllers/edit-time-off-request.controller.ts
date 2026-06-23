import { Body, Controller, Param, Put, UseGuards } from '@nestjs/common'
import { z } from 'zod'
import { JwtAuthGuard } from '../../auth/jwt-auth.guard.js'
import { RolesGuard } from '../../auth/roles.guard.js'
import { Roles } from '../../auth/roles.decorator.js'
import { CurrentUser } from '../../auth/current-user-decorator.js'
import type { UserPayload } from '../../auth/jwt.strategy.js'
import { ZodValidationPipe } from '../pipes/zod-validation-pipe.js'
import { EditTimeOffRequestUseCase } from '../../../domain/time-off/application/use-cases/edit-time-off-request.js'
import { TimeOffRequestPresenter } from '../presenters/time-off-request-presenter.js'
import { mapTimeOffErrorToHttpException } from '../presenters/time-off-error-mapper.js'

const editTimeOffRequestBodySchema = z.object({
  startDate: z.coerce.date(),
  endDate: z.coerce.date(),
  daysRequested: z.number(),
})

type EditTimeOffRequestBody = z.infer<typeof editTimeOffRequestBodySchema>

const bodyValidationPipe = new ZodValidationPipe(editTimeOffRequestBodySchema)

@Controller('/time-off-requests/:id')
@UseGuards(JwtAuthGuard, RolesGuard)
export class EditTimeOffRequestController {
  constructor(private readonly editTimeOffRequest: EditTimeOffRequestUseCase) {}

  @Put()
  @Roles('EMPLOYEE')
  async handle(
    @Param('id') id: string,
    @Body(bodyValidationPipe) body: EditTimeOffRequestBody,
    @CurrentUser() user: UserPayload,
  ) {
    const result = await this.editTimeOffRequest.execute({
      requestId: id,
      employeeId: user.sub,
      startDate: body.startDate,
      endDate: body.endDate,
      daysRequested: body.daysRequested,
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
