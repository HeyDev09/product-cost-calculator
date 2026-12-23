// Input validation helpers. The API never trusts the request body: every field is
// checked here, and a bad value becomes a 400 Bad Request with a clear message.

/** An error that carries an HTTP status code. The error handler in server.ts sends it to the client. */
export class HttpError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

type Body = Record<string, unknown>;

export function asObject(body: unknown): Body {
  if (typeof body !== "object" || body === null || Array.isArray(body)) {
    throw new HttpError(400, "Request body must be a JSON object");
  }
  return body as Body;
}

export function requireString(body: Body, field: string, maxLength = 100): string {
  const v = body[field];
  if (typeof v !== "string" || v.trim() === "") throw new HttpError(400, `'${field}' must be a non-empty string`);
  if (v.length > maxLength) throw new HttpError(400, `'${field}' must be at most ${maxLength} characters`);
  return v.trim();
}

/** A number that must be >= 0 (or > 0 when `positive` is true). */
export function requireNumber(body: Body, field: string, positive = false): number {
  const v = body[field];
  if (typeof v !== "number" || !Number.isFinite(v)) throw new HttpError(400, `'${field}' must be a number`);
  if (positive ? v <= 0 : v < 0) throw new HttpError(400, `'${field}' must be ${positive ? "greater than 0" : "0 or more"}`);
  return v;
}

export function optionalNumber(body: Body, field: string, positive = false): number | undefined {
  return body[field] === undefined ? undefined : requireNumber(body, field, positive);
}

/** Part IDs look like "SCREW-M6": capital letters, digits and dashes. */
export function requirePartId(body: Body, field: string): string {
  const v = requireString(body, field, 30).toUpperCase();
  if (!/^[A-Z0-9-]+$/.test(v)) throw new HttpError(400, `'${field}' may only contain letters, digits and '-'`);
  return v;
}
