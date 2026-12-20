/**
 * @file Reporting crashes in the browser. The server writes them to its log as `client-error`.
 */

const MAX_REPORTS = 5

/** Tells the server about crashes, so they appear in its log. Returns a function that stops it. */
export function reportErrors(): () => void {
  let left = MAX_REPORTS
  /** Sends one error, until the limit for this page is reached. */
  const report = (error: unknown) => {
    if (left-- <= 0) return
    const body = JSON.stringify({
      message: String(error).slice(0, 500),
      stack: error instanceof Error ? error.stack?.slice(0, 2000) : undefined,
      page: location.pathname.slice(0, 200),
    })
    fetch('/api/client-error', { method: 'POST', keepalive: true, headers: { 'content-type': 'application/json' }, body })
      .catch(() => { /* Nothing more can be done. */ })
  }
  /** Errors thrown while code runs. */
  const onError = (e: ErrorEvent) => report(e.error ?? e.message)
  /** Promises that fail with nobody handling it. */
  const onRejection = (e: PromiseRejectionEvent) => report(e.reason)
  window.addEventListener('error', onError)
  window.addEventListener('unhandledrejection', onRejection)
  return () => {
    window.removeEventListener('error', onError)
    window.removeEventListener('unhandledrejection', onRejection)
  }
}
