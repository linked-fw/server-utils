/**
 * The error a server call rejects with when the caller opts in with
 * `rejectOnError: true` (see `CallConfig`).
 *
 * `status` is the HTTP status of the failed response (e.g. 500 for a provider
 * method that threw, 501 for a call no provider handles). `message` is the
 * server's `{error}` message when it sent one, or the status text otherwise.
 *
 * A LinkedServer also throws it for backend-to-backend calls, so the `status`
 * is available on both the HTTP path and the local server path.
 */
import { brandLinkedError, isLinkedError } from '@_linked/core/utils/linkedError';

export class ServerCallError extends Error {
  readonly status: number;
  /** The server's `code` for this refusal, when it sent one with its `{error}`. */
  readonly code?: string;
  /**
   * The server's own `{error}` message; absent when the answer had none, such as a gateway's. Core's
   * `isOutcomeUnknown` reads it: a write that failed with a 5xx without it may have been carried out.
   */
  readonly detail?: string;

  constructor(
    status: number,
    message: string,
    options?: { cause?: unknown; code?: string; detail?: string }
  ) {
    super(message);
    this.name = 'ServerCallError';
    this.status = status;
    if (options?.code !== undefined) this.code = options.code;
    if (options?.detail !== undefined) this.detail = options.detail;
    if (options && 'cause' in options) {
      (this as any).cause = options.cause;
    }
  }

  /**
   * True for a `ServerCallError`, including one created by another copy of this
   * package (so it does not rely on `instanceof`). Equivalent to
   * `isLinkedError(err, ServerCallError)`, plus the `name`/`status` check for an
   * error from a copy that predates the brand.
   */
  static is(err: unknown): err is ServerCallError {
    if (isLinkedError(err, ServerCallError)) return true;
    return (
      !!err &&
      typeof err === 'object' &&
      (err as any).name === 'ServerCallError' &&
      typeof (err as any).status === 'number'
    );
  }
}
brandLinkedError(ServerCallError, '@_linked/server-utils', 'ServerCallError');
