import { Module } from '@nestjs/common'
import { ConfigModule } from '@nestjs/config'
import { envSchema } from './env/env.js'
import { EnvModule } from './env/env.module.js'
import { AuthModule } from './auth/auth.module.js'
import { UsersService } from './users/users.service.js'
import { UsersController } from './users/users.controller.js'
import { SessionsController } from './users/sessions.controller.js'

@Module({
  imports: [
    ConfigModule.forRoot({
      validate: (env) => envSchema.parse(env),
      isGlobal: true,
    }),
    EnvModule,
    AuthModule,
  ],
  controllers: [UsersController, SessionsController],
  providers: [UsersService],
})
export class AppModule {}
