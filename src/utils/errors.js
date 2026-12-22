export class AppError extends Error {
  constructor(status, code, message, details = undefined) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export function sendOk(res, data, status = 200, extraMeta = {}) {
  return res.status(status).json({
    success: true,
    data,
    meta: {
      requestId: res.locals.requestId,
      serverTime: new Date().toISOString(),
      ...extraMeta,
    },
  });
}

export function sendError(res, status, code, message, details = undefined) {
  return res.status(status).json({
    success: false,
    error: {
      code,
      message,
      ...(details ? { details } : {}),
    },
    meta: {
      requestId: res.locals.requestId,
    },
  });
}
