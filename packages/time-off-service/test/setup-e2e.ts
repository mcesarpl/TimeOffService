import { PrismaClient } from '@prisma/client'
import { randomUUID } from 'node:crypto'
import { execSync } from 'node:child_process'
import { unlinkSync } from 'node:fs'
import { NestFactory } from '@nestjs/core'
import type { INestApplication } from '@nestjs/common'
import 'dotenv/config'
// Cross-package import: the hcm-mock service is a sibling package in this
// monorepo. Starting a real instance of it here lets time-off-service's
// e2e suite exercise the actual HttpHcmGateway over HTTP, instead of
// stubbing the HCM integration — see TRD.md section 9 ("Contract" row).
import { AppModule as HcmMockAppModule } from '../../hcm-mock/src/app.module.js'

let databasePath: string
let hcmMockApp: INestApplication

function generateUniqueDatabaseURL() {
  databasePath = `./test-${randomUUID()}.db`
  return `file:${databasePath}`
}

beforeAll(async () => {
  process.env.DATABASE_URL = generateUniqueDatabaseURL()

  execSync('pnpm prisma db push --skip-generate')

  hcmMockApp = await NestFactory.create(HcmMockAppModule, { logger: false })
  await hcmMockApp.listen(0)

  const address = hcmMockApp.getHttpServer().address()
  process.env.HCM_MOCK_URL = `http://127.0.0.1:${address.port}`
})

afterAll(async () => {
  await hcmMockApp.close()

  const prisma = new PrismaClient()
  await prisma.$disconnect()

  try {
    unlinkSync(databasePath)
  } catch {
    // file may already be gone, nothing to clean up
  }
})
