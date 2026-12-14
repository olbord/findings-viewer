// Domain errors thrown by services. They carry no HTTP semantics;
// the transport layer (see app.ts) maps them to status codes.

export class NotFoundError extends Error {
  override name = 'NotFoundError';
}
