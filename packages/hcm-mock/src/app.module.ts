import { Module } from '@nestjs/common'
import { HcmController } from './hcm.controller.js'
import { HcmStoreService } from './hcm-store.service.js'

@Module({
  controllers: [HcmController],
  providers: [HcmStoreService],
})
export class AppModule {}
