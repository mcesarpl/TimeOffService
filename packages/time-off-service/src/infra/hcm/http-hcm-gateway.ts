import { Injectable } from '@nestjs/common'
import axios, { type AxiosInstance } from 'axios'
import {
  HcmGateway,
  type HcmBalanceLookupResult,
  type HcmDebitParams,
  type HcmDebitResult,
  type HcmTransactionStatusResult,
} from '../../domain/time-off/application/gateways/hcm-gateway.js'
import { EnvService } from '../env/env.service.js'

/**
 * Real implementation of HcmGateway, talking to the hcm-mock service over
 * HTTP. Any response that doesn't match one of the contract's known shapes
 * (timeout, network error, unexpected status/payload) is normalized into
 * `AMBIGUOUS` rather than propagated as a thrown exception — callers always
 * get a discriminated outcome to branch on. See TRD.md section 6.1.
 */
@Injectable()
export class HttpHcmGateway extends HcmGateway {
  private readonly client: AxiosInstance

  constructor(env: EnvService) {
    super()
    const baseURL = env.get('HCM_MOCK_URL')
    this.client = axios.create({
      baseURL,
      timeout: 5000,
      validateStatus: () => true,
    })
  }

  async getBalance(
    employeeId: string,
    locationId: string,
  ): Promise<HcmBalanceLookupResult> {
    try {
      const response = await this.client.get('/balances', {
        params: { employeeId, locationId },
      })

      if (
        response.status === 200 &&
        typeof response.data?.balance === 'number'
      ) {
        return {
          outcome: 'FOUND',
          balance: response.data.balance,
          asOf: new Date(response.data.asOf),
        }
      }

      if (response.status === 404) {
        return { outcome: 'INVALID_DIMENSIONS' }
      }

      return {
        outcome: 'AMBIGUOUS',
        reason: `Unexpected response from HCM: HTTP ${response.status}`,
      }
    } catch (error) {
      return { outcome: 'AMBIGUOUS', reason: describeNetworkError(error) }
    }
  }

  async debit(params: HcmDebitParams): Promise<HcmDebitResult> {
    try {
      const response = await this.client.post('/debits', params)

      if (response.status === 200 && response.data?.status === 'SUCCESS') {
        return {
          outcome: 'SUCCESS',
          transactionId: response.data.transactionId,
          balanceAfter: response.data.balanceAfter,
        }
      }

      if (response.status === 409) {
        return {
          outcome: 'INSUFFICIENT_BALANCE',
          currentBalance: response.data?.currentBalance,
        }
      }

      if (response.status === 404) {
        return { outcome: 'INVALID_DIMENSIONS' }
      }

      return {
        outcome: 'AMBIGUOUS',
        reason: `Unexpected response from HCM: HTTP ${response.status}`,
      }
    } catch (error) {
      return { outcome: 'AMBIGUOUS', reason: describeNetworkError(error) }
    }
  }

  async getTransactionStatus(
    idempotencyKey: string,
  ): Promise<HcmTransactionStatusResult> {
    try {
      const response = await this.client.get(`/transactions/${idempotencyKey}`)

      if (response.status === 200 && response.data?.status === 'PROCESSED') {
        return {
          outcome: 'PROCESSED',
          transactionId: response.data.transactionId,
          balanceAfter: response.data.balanceAfter,
        }
      }

      if (response.status === 404) {
        return { outcome: 'NOT_FOUND' }
      }

      return {
        outcome: 'AMBIGUOUS',
        reason: `Unexpected response from HCM: HTTP ${response.status}`,
      }
    } catch (error) {
      return { outcome: 'AMBIGUOUS', reason: describeNetworkError(error) }
    }
  }
}

function describeNetworkError(error: unknown): string {
  if (axios.isAxiosError(error)) {
    if (error.code === 'ECONNABORTED') {
      return 'request to HCM timed out'
    }

    return `network error talking to HCM: ${error.message}`
  }

  return 'unknown error talking to HCM'
}
