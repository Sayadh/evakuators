import { describe, expect, it } from 'vitest'
import { showsDispatchBar } from '~/utils/showsDispatchBar'

/**
 * The floating call button: on every visitor page (one design since
 * 2026-12-15), never on a driver profile or on our own and the drivers' pages.
 */
describe('showsDispatchBar', () => {
  it('shows on every visitor page', () => {
    for (const path of [
      '/',
      '/regions',
      '/regions/kotayk',
      '/regions/kotayk/abovyan',
      '/yerevan',
      '/yerevan/arabkir',
      '/evakuator',
      '/free-routes',
      '/manipulator',
      '/tsanr-tehnika/kotayk',
      '/gner',
      '/about',
      '/contact',
      '/links',
    ]) {
      expect(showsDispatchBar(path), path).toBe(true)
    }
  })

  it('treats a trailing slash and the /ru, /en prefixes as the same page', () => {
    expect(showsDispatchBar('/regions/')).toBe(true)
    for (const prefix of ['/ru', '/en']) {
      expect(showsDispatchBar(prefix)).toBe(true)
      expect(showsDispatchBar(`${prefix}/`)).toBe(true)
      expect(showsDispatchBar(`${prefix}/yerevan/arabkir`)).toBe(true)
      expect(showsDispatchBar(`${prefix}/tow-trucks/some-driver`)).toBe(false)
      expect(showsDispatchBar(`${prefix}/register`)).toBe(false)
    }
  })

  it('stays off a driver profile, which has its own sticky bar', () => {
    // The operator's number pinned over the number of the driver who paid to be on that page
    expect(showsDispatchBar('/tow-trucks/some-driver')).toBe(false)
    expect(showsDispatchBar('/tow-trucks/some-driver/')).toBe(false)
  })

  it('stays out of the panel and the driver-facing pages', () => {
    for (const path of ['/admin', '/admin/drivers', '/dashboard', '/driver-app/delete-account', '/payment/idram/failed', '/login', '/register']) {
      expect(showsDispatchBar(path), path).toBe(false)
    }
  })

  it('does not mistake a page that merely starts with the same letters for an excluded one', () => {
    expect(showsDispatchBar('/registered-drivers')).toBe(true)
    expect(showsDispatchBar('/adminx')).toBe(true)
  })
})
