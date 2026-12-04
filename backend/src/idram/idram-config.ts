import type { AppConfig } from '../config/configuration'

/**
 * Whether this environment has merchant credentials, and therefore whether it
 * can take card payments at all. Blank is a normal state, not a
 * misconfiguration — see `IDRAM_REC_ACCOUNT` in `env.validation.ts`.
 */
export function isIdramConfigured(credentials: AppConfig['idram']): boolean {
  return credentials.recAccount.length > 0 && credentials.secretKey.length > 0
}
