import type { Instrumentation } from 'next';

/**
 * Next's server-error hook: every server error becomes one server_error
 * Event, by route template (the landing page, the sign-in callback, the start
 * page, Tree pages, else 'other') and error type (src/events/requestError.ts). The fixture
 * build loads `src/instrumentation.e2e.ts` instead, which re-exports this.
 * Never throws; on the edge runtime it does nothing.
 */
export const onRequestError: Instrumentation.onRequestError = async (error, request, context) => {
  if (process.env.NEXT_RUNTIME !== 'nodejs') return;
  try {
    const { reportRequestError } = await import('./events/requestError');
    await reportRequestError(error, request, context);
  } catch {
    // Recording an error must never become one.
  }
};
