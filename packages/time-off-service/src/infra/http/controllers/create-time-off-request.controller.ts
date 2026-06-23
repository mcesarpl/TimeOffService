import { Body, Controller, Post, UseGuards } from '@nestjs/common'
import { z } from 'zod'
import { JwtAuthGuard } from '../../auth/jwt-auth.guard.js'
import { RolesGuard } from '../../auth/roles.guard.js'
import { Roles } from '../../auth/roles.decorator.js'
import { CurrentUser } from '../../auth/current-user-decorator.js'
import type { UserPayload } from '../../auth/jwt.strategy.js'
import { ZodValidationPipe } from '../pipes/zod-validation-pipe.js'
import { CreateTimeOffRequestUseCase } from '../../../domain/time-off/application/use-cases/create-time-off-request.js'
import { TimeOffRequestPresenter } from '../presenters/time-off-request-presenter.js'
import { mapTimeOffErrorToHttpException } from '../presenters/time-off-error-mapper.js'

const createTimeOffRequestBodySchema = z.object({
  locationId: z.string().min(1),
  startDate: z.coerce.date(),
  endDate: z.coerce.date(),
  daysRequested: z.number(),
})

type CreateTimeOffRequestBody = z.infer<typeof createTimeOffRequestBodySchema>

const bodyValidationPipe = new ZodValidationPipe(createTimeOffRequestBodySchema)

@Controller('/time-off-requests')
@UseGuards(JwtAuthGuard, RolesGuard)
export class CreateTimeOffRequestController {
  constructor(
    private readonly createTimeOffRequest: CreateTimeOffRequestUseCase,
  ) {}

  @Post()
  @Roles('EMPLOYEE')
  async handle(
    @Body(bodyValidationPipe) body: CreateTimeOffRequestBody,
    @CurrentUser() user: UserPayload,
  ) {
    const result = await this.createTimeOffRequest.execute({
      employeeId: user.sub,
      locationId: body.locationId,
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
