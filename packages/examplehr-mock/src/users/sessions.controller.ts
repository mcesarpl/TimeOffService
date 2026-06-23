import { Body, Controller, Post, UnauthorizedException } from '@nestjs/common'
import { JwtService } from '@nestjs/jwt'
import { compare } from 'bcryptjs'
import { z } from 'zod'
import { ZodValidationPipe } from '../pipes/zod-validation-pipe.js'
import { UsersService } from './users.service.js'

const createSessionBodySchema = z.object({
  email: z.email(),
  password: z.string().min(1),
})

type CreateSessionBody = z.infer<typeof createSessionBodySchema>

const bodyValidationPipe = new ZodValidationPipe(createSessionBodySchema)

@Controller('/sessions')
export class SessionsController {
  constructor(
    private readonly usersService: UsersService,
    private readonly jwtService: JwtService,
  ) {}

  @Post()
  async create(@Body(bodyValidationPipe) body: CreateSessionBody) {
    const user = this.usersService.findByEmail(body.email)

    if (!user) {
      throw new UnauthorizedException('Invalid credentials')
    }

    const passwordMatches = await compare(body.password, user.passwordHash)

    if (!passwordMatches) {
      throw new UnauthorizedException('Invalid credentials')
    }

    const accessToken = this.jwtService.sign({
      sub: user.id,
      role: user.role,
    })

    return { accessToken }
  }
}
