// Domain errors thrown by services. They carry no HTTP semantics;
// the transport layer (see app.ts) maps them to status codes.

export class NotFoundError extends Error {
  override name = 'NotFoundError';
}

/** Input is well-formed but inconsistent with the data model (e.g. a parameter the template does not take). */
export class ValidationError extends Error {
  override name = 'ValidationError';
  readonly details: string[];

  constructor(message: string, details: string[] = []) {
    super(message);
    this.details = details;
  }
}
