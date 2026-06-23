import { Module } from '@nestjs/common'
import { EnvModule } from '../env/env.module'
import { HcmGateway } from '../../domain/time-off/application/gateways/hcm-gateway'
import { HttpHcmGateway } from './http-hcm-gateway'

@Module({
  imports: [EnvModule],
  providers: [{ provide: HcmGateway, useClass: HttpHcmGateway }],
  exports: [HcmGateway],
})
export class HcmModule {}
