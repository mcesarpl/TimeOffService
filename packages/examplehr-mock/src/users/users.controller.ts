import {
  Body,
  Controller,
  ForbiddenException,
  Get,
  NotFoundException,
  Param,
  Post,
  UseGuards,
} from '@nestjs/common'
import { z } from 'zod'
import { ZodValidationPipe } from '../pipes/zod-validation-pipe.js'
import { JwtAuthGuard } from '../auth/jwt-auth.guard.js'
import { CurrentUser } from '../auth/current-user-decorator.js'
import { userRoleSchema, type UserPayload } from '../auth/jwt.strategy.js'
import { UsersService } from './users.service.js'
import { UserPresenter } from './user-presenter.js'

const createUserBodySchema = z.object({
  name: z.string().min(1),
  email: z.email(),
  password: z.string().min(6),
  role: userRoleSchema,
})

type CreateUserBody = z.infer<typeof createUserBodySchema>

const bodyValidationPipe = new ZodValidationPipe(createUserBodySchema)

@Controller('/users')
export class UsersController {
  constructor(private readonly usersService: UsersService) {}

  @Post()
  async create(@Body(bodyValidationPipe) body: CreateUserBody) {
    const user = await this.usersService.create(body)

    return { user: UserPresenter.toHTTP(user) }
  }

  @Get('/:id')
  @UseGuards(JwtAuthGuard)
  findById(@Param('id') id: string, @CurrentUser() requester: UserPayload) {
    const isSelf = requester.sub === id
    const isPrivileged =
      requester.role === 'MANAGER' || requester.role === 'ADMIN'

    if (!isSelf && !isPrivileged) {
      throw new ForbiddenException(
        'You can only look up your own user, unless you are a MANAGER or ADMIN',
      )
    }

    const user = this.usersService.findById(id)

    if (!user) {
      throw new NotFoundException()
    }

    return { user: UserPresenter.toHTTP(user) }
  }
}
