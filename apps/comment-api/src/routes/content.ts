import { Hono } from "hono";

import {
  HttpError,
  createHttpError,
} from "../http/errors";
import { createAuthMiddleware } from "../middleware/auth";
import type { AuthService } from "../services/authService";
import type { ContentService } from "../services/contentService";
import { GithubError } from "../services/githubService";
import { ContentValidationError } from "../validation/contentSchemas";

interface CreateContentRouteOptions {
  authService: AuthService;
  contentService: ContentService;
}

export function createContentRoute({
  authService,
  contentService,
}: CreateContentRouteOptions) {
  const route = new Hono();

  route.use("/*", createAuthMiddleware(authService));

  route.get("/meta", async (c) => {
    const meta = await withContentErrors(() => contentService.getMeta());
    return c.json(meta);
  });

  route.get("/posts", async (c) => {
    const posts = await withContentErrors(() => contentService.listPosts());
    return c.json({ posts });
  });

  route.get("/posts/*", async (c) => {
    // Hono 4.12 的 `c.req.param("*")` 不返回通配内容，这里从已解码的请求路径中截取
    const routePath = c.req.routePath;
    const prefix = routePath.endsWith("*") ? routePath.slice(0, -1) : "/posts/";
    const path = c.req.path.startsWith(prefix) ? c.req.path.slice(prefix.length) : "";
    const post = await withContentErrors(() => contentService.getPost(path));
    return c.json(post);
  });

  route.put("/posts", async (c) => {
    const json = await readJson(c.req.raw);
    const result = await withContentErrors(() => contentService.savePost(json));
    return c.json(result);
  });

  route.post("/assets", async (c) => {
    const json = await readJson(c.req.raw);
    const result = await withContentErrors(() => contentService.uploadAsset(json));
    return c.json(result, 201);
  });

  return route;
}

async function withContentErrors<T>(action: () => Promise<T>): Promise<T> {
  try {
    return await action();
  } catch (error) {
    if (error instanceof HttpError) {
      throw error;
    }
    if (error instanceof ContentValidationError) {
      throw createHttpError(400, "BAD_REQUEST", error.message);
    }
    if (error instanceof GithubError) {
      throw mapGithubError(error);
    }
    throw error;
  }
}

function mapGithubError(error: GithubError) {
  switch (error.kind) {
    case "conflict":
      return createHttpError(409, "CONFLICT", error.message);
    case "not_found":
      return createHttpError(404, "NOT_FOUND", error.message);
    case "rate_limited":
      return createHttpError(429, "RATE_LIMITED", error.message);
    case "validation_failed":
      return createHttpError(400, "BAD_REQUEST", error.message);
    case "unauthorized":
    case "forbidden":
    case "unavailable":
    default:
      return createHttpError(502, "BAD_GATEWAY", error.message);
  }
}

async function readJson(request: Request) {
  try {
    return await request.json();
  } catch {
    throw createHttpError(400, "BAD_REQUEST", "请求体必须是合法 JSON");
  }
}
