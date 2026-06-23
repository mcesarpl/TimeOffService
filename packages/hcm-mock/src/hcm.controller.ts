import {
  Body,
  Controller,
  ConflictException,
  Get,
  HttpCode,
  NotFoundException,
  Param,
  Post,
  Query,
} from '@nestjs/common'
import { z } from 'zod'
import { HcmStoreService } from './hcm-store.service.js'
import { ZodValidationPipe } from './pipes/zod-validation-pipe.js'

const balanceQuerySchema = z.object({
  employeeId: z.string().min(1),
  locationId: z.string().min(1),
})

const debitBodySchema = z.object({
  employeeId: z.string().min(1),
  locationId: z.string().min(1),
  days: z.number().positive(),
  idempotencyKey: z.string().min(1),
})

const seedBalanceBodySchema = z.object({
  employeeId: z.string().min(1),
  locationId: z.string().min(1),
  balance: z.number().min(0),
})

const applyBonusBodySchema = z.object({
  employeeId: z.string().min(1),
  locationId: z.string().min(1),
  days: z.number(),
})

@Controller()
export class HcmController {
  constructor(private readonly store: HcmStoreService) {}

  @Get('/balances')
  getBalance(
    @Query(new ZodValidationPipe(balanceQuerySchema))
    query: z.infer<typeof balanceQuerySchema>,
  ) {
    const balance = this.store.getBalance(query.employeeId, query.locationId)

    if (balance === undefined) {
      throw new NotFoundException()
    }

    return {
      employeeId: query.employeeId,
      locationId: query.locationId,
      balance,
      asOf: new Date(),
    }
  }

  @Post('/debits')
  @HttpCode(200)
  debit(
    @Body(new ZodValidationPipe(debitBodySchema))
    body: z.infer<typeof debitBodySchema>,
  ) {
    const result = this.store.debit(body)

    if (result.status === 'INVALID_DIMENSIONS') {
      throw new NotFoundException(result)
    }

    if (result.status === 'INSUFFICIENT_BALANCE') {
      throw new ConflictException(result)
    }

    return result
  }

  @Get('/transactions/:idempotencyKey')
  getTransaction(@Param('idempotencyKey') idempotencyKey: string) {
    const transaction = this.store.getTransaction(idempotencyKey)

    if (!transaction) {
      throw new NotFoundException({ status: 'NOT_FOUND' })
    }

    return { idempotencyKey, status: 'PROCESSED', ...transaction }
  }

  @Post('/admin/seed-balance')
  @HttpCode(204)
  seedBalance(
    @Body(new ZodValidationPipe(seedBalanceBodySchema))
    body: z.infer<typeof seedBalanceBodySchema>,
  ) {
    this.store.seedBalance(body.employeeId, body.locationId, body.balance)
  }

  @Post('/admin/apply-bonus')
  @HttpCode(204)
  applyBonus(
    @Body(new ZodValidationPipe(applyBonusBodySchema))
    body: z.infer<typeof applyBonusBodySchema>,
  ) {
    this.store.applyBonus(body.employeeId, body.locationId, body.days)
  }
}
