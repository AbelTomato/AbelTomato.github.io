import { createMiddleware } from "hono/factory";

import { createHttpError } from "../http/errors";

interface RateLimitOptions {
  windowMs: number;
  maxRequests: number;
  /** 需要计数的 HTTP 方法，默认仅 POST（保持评论接口原有行为） */
  methods?: string[];
}

interface Bucket {
  count: number;
  resetAt: number;
}

export function createRateLimitMiddleware({
  windowMs,
  maxRequests,
  methods = ["POST"],
}: RateLimitOptions) {
  const buckets = new Map<string, Bucket>();
  const countedMethods = new Set(methods.map((method) => method.toUpperCase()));

  return createMiddleware(async (c, next) => {
    if (!countedMethods.has(c.req.method.toUpperCase())) {
      await next();
      return;
    }

    const now = Date.now();
    const key = `${getClientIp(c.req.raw)}:${c.req.path}`;
    const bucket = buckets.get(key);

    if (!bucket || bucket.resetAt <= now) {
      buckets.set(key, { count: 1, resetAt: now + windowMs });
      await next();
      return;
    }

    bucket.count += 1;

    if (bucket.count > maxRequests) {
      throw createHttpError(429, "RATE_LIMITED", "请求过于频繁，请稍后再试");
    }

    await next();
  });
}

function getClientIp(request: Request) {
  return (
    request.headers.get("cf-connecting-ip") ??
    request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ??
    "unknown"
  );
}