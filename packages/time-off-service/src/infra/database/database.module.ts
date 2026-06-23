import { Module } from '@nestjs/common'
import { PrismaService } from './prisma/prisma.service'
import { EnvModule } from '../env/env.module'
import { TimeOffRequestsRepository } from '../../domain/time-off/application/repositories/time-off-requests-repository'
import { PrismaTimeOffRequestsRepository } from './prisma/repositories/prisma-time-off-requests-repository'

@Module({
  imports: [EnvModule],
  providers: [
    PrismaService,
    {
      provide: TimeOffRequestsRepository,
      useClass: PrismaTimeOffRequestsRepository,
    },
  ],
  exports: [PrismaService, TimeOffRequestsRepository],
})
export class DatabaseModule {}
