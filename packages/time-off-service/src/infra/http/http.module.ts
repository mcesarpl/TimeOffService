import { Module } from '@nestjs/common'
import { DatabaseModule } from '../database/database.module'
import { HcmModule } from '../hcm/hcm.module'
import { CreateTimeOffRequestController } from './controllers/create-time-off-request.controller'
import { EditTimeOffRequestController } from './controllers/edit-time-off-request.controller'
import { ApproveTimeOffRequestController } from './controllers/approve-time-off-request.controller'
import { RejectTimeOffRequestController } from './controllers/reject-time-off-request.controller'
import { FetchPendingTimeOffRequestsController } from './controllers/fetch-pending-time-off-requests.controller'
import { FetchMyTimeOffRequestsController } from './controllers/fetch-my-time-off-requests.controller'
import { ResolveReconciliationController } from './controllers/resolve-reconciliation.controller'
import { FetchLiveBalanceController } from './controllers/fetch-live-balance.controller'
import { CreateTimeOffRequestUseCase } from '../../domain/time-off/application/use-cases/create-time-off-request'
import { EditTimeOffRequestUseCase } from '../../domain/time-off/application/use-cases/edit-time-off-request'
import { ApproveTimeOffRequestUseCase } from '../../domain/time-off/application/use-cases/approve-time-off-request'
import { RejectTimeOffRequestUseCase } from '../../domain/time-off/application/use-cases/reject-time-off-request'
import { FetchPendingRequestsForManagerUseCase } from '../../domain/time-off/application/use-cases/fetch-pending-requests-for-manager'
import { FetchMyTimeOffRequestsUseCase } from '../../domain/time-off/application/use-cases/fetch-my-time-off-requests'
import { ResolveReconciliationUseCase } from '../../domain/time-off/application/use-cases/resolve-reconciliation'
import { FetchLiveBalanceUseCase } from '../../domain/time-off/application/use-cases/fetch-live-balance'

@Module({
  imports: [DatabaseModule, HcmModule],
  controllers: [
    CreateTimeOffRequestController,
    EditTimeOffRequestController,
    ApproveTimeOffRequestController,
    RejectTimeOffRequestController,
    FetchPendingTimeOffRequestsController,
    FetchMyTimeOffRequestsController,
    ResolveReconciliationController,
    FetchLiveBalanceController,
  ],
  providers: [
    CreateTimeOffRequestUseCase,
    EditTimeOffRequestUseCase,
    ApproveTimeOffRequestUseCase,
    RejectTimeOffRequestUseCase,
    FetchPendingRequestsForManagerUseCase,
    FetchMyTimeOffRequestsUseCase,
    ResolveReconciliationUseCase,
    FetchLiveBalanceUseCase,
  ],
})
export class HttpModule {}
