/**
 * @file Runs before every unit test file. It fills in what jsdom lacks and cleans up after each test.
 */

import { afterEach } from 'vitest'

if (typeof document !== 'undefined') {
  // jsdom does not implement modal dialogs.
  HTMLDialogElement.prototype.showModal ??= function () { this.open = true }
  HTMLDialogElement.prototype.close ??= function () { this.open = false; this.dispatchEvent(new Event('close')) }
  // Tests click faster than people do. The tests of the guard itself turn it back on.
  const { tapGuard } = await import('../src/client/tapGuard.ts')
  tapGuard.ms = 0
  const { cleanup } = await import('@testing-library/react')
  afterEach(() => { cleanup(); localStorage.clear(); sessionStorage.clear() })
}
