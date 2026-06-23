import { Controller, Get, UseGuards } from '@nestjs/common'
import { JwtAuthGuard } from '../../auth/jwt-auth.guard.js'
import { RolesGuard } from '../../auth/roles.guard.js'
import { Roles } from '../../auth/roles.decorator.js'
import { FetchPendingRequestsForManagerUseCase } from '../../../domain/time-off/application/use-cases/fetch-pending-requests-for-manager.js'
import { TimeOffRequestPresenter } from '../presenters/time-off-request-presenter.js'

@Controller('/time-off-requests/pending')
@UseGuards(JwtAuthGuard, RolesGuard)
export class FetchPendingTimeOffRequestsController {
  constructor(
    private readonly fetchPendingRequestsForManager: FetchPendingRequestsForManagerUseCase,
  ) {}

  @Get()
  @Roles('MANAGER')
  async handle() {
    const result = await this.fetchPendingRequestsForManager.execute()

    return {
      timeOffRequests: result.value.timeOffRequests.map(
        TimeOffRequestPresenter.toHTTP,
      ),
    }
  }
}
