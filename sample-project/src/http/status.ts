/** The only status codes this service emits. */
export const Status = {
  Ok: 200,
  Created: 201,
  NoContent: 204,
  BadRequest: 400,
  Unauthorized: 401,
  Forbidden: 403,
  NotFound: 404,
  Conflict: 409,
  UnprocessableContent: 422,
  TooManyRequests: 429,
  InternalServerError: 500,
} as const;
