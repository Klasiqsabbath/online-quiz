import type { AppError } from '../middleware/errorHandler';

export function httpError(
  statusCode: number,
  code: string,
  message: string,
  field: string | null = null
): AppError {
  const err = new Error(message) as AppError;
  err.statusCode = statusCode;
  err.code = code;
  err.field = field;
  return err;
}
