import 'reflect-metadata'
import { ForbiddenException, UnauthorizedException } from '@nestjs/common'
import bcrypt from 'bcrypt'
import { describe, expect, it, vi } from 'vitest'
import { DriverAuthService } from '../src/driver-auth/driver-auth.service'

/** A driver an admin took off the site cannot sign in; not paying never restricts anyone. */

const PASSWORD = 'test-password'

async function buildService(
  truck: { isActive: boolean } | null,
): Promise<DriverAuthService> {
  const passwordHash = await bcrypt.hash(PASSWORD, 4)
  const repository = {
    findByMainPhoneAnyStatus: vi.fn(async () =>
      truck
        ? {
            id: 7,
            slug: 'test-driver',
            passwordHash,
            mustChangePassword: false,
            isActive: truck.isActive,
          }
        : null,
    ),
  }
  const jwt = { signAsync: vi.fn(async () => 'signed-token') }
  const privacyConsent = { requiresConsent: vi.fn(async () => false) }
  const config = { getOrThrow: () => 'a-secret-long-enough-for-tests' }

  return new DriverAuthService(
    repository as never,
    jwt as never,
    privacyConsent as never,
    config as never,
  )
}

describe('DriverAuthService.login — deactivated drivers', () => {
  it('refuses a deactivated driver', async () => {
    const service = await buildService({ isActive: false })
    await expect(service.login('+37491000001', PASSWORD)).rejects.toBeInstanceOf(ForbiddenException)
  })

  it('still lets an ordinary active driver in', async () => {
    const service = await buildService({ isActive: true })
    await expect(service.login('+37491000001', PASSWORD)).resolves.toMatchObject({ towTruckId: 7 })
  })

  it('answers 401, not 403, for a wrong password on a deactivated account', async () => {
    // Order matters: the deactivation check sits AFTER the password check, so
    // the 403 never becomes an oracle for "this number exists and is banned".
    const service = await buildService({ isActive: false })
    await expect(service.login('+37491000001', 'wrong-password')).rejects.toBeInstanceOf(
      UnauthorizedException,
    )
  })

  it('answers 401 for a phone nobody has', async () => {
    const service = await buildService(null)
    await expect(service.login('+37499999999', PASSWORD)).rejects.toBeInstanceOf(
      UnauthorizedException,
    )
  })
})
