import { Body, Controller, Param, Post, UseGuards } from '@nestjs/common'
import { z } from 'zod'
import { JwtAuthGuard } from '../../auth/jwt-auth.guard.js'
import { RolesGuard } from '../../auth/roles.guard.js'
import { Roles } from '../../auth/roles.decorator.js'
import { ZodValidationPipe } from '../pipes/zod-validation-pipe.js'
import { ResolveReconciliationUseCase } from '../../../domain/time-off/application/use-cases/resolve-reconciliation.js'
import { TimeOffRequestPresenter } from '../presenters/time-off-request-presenter.js'
import { mapTimeOffErrorToHttpException } from '../presenters/time-off-error-mapper.js'

const resolveReconciliationBodySchema = z.object({
  outcome: z.enum(['APPROVED', 'NOT_APPROVED']),
})

type ResolveReconciliationBody = z.infer<typeof resolveReconciliationBodySchema>

const bodyValidationPipe = new ZodValidationPipe(
  resolveReconciliationBodySchema,
)

@Controller('/time-off-requests/:id/resolve-reconciliation')
@UseGuards(JwtAuthGuard, RolesGuard)
export class ResolveReconciliationController {
  constructor(
    private readonly resolveReconciliation: ResolveReconciliationUseCase,
  ) {}

  @Post()
  @Roles('ADMIN')
  async handle(
    @Param('id') id: string,
    @Body(bodyValidationPipe) body: ResolveReconciliationBody,
  ) {
    const result = await this.resolveReconciliation.execute({
      requestId: id,
      outcome: body.outcome,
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
