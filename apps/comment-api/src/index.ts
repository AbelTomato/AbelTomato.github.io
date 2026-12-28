import { serve } from "@hono/node-server";

import { createApp } from "./app";
import { loadConfig } from "./config";
import { loadLocalEnv } from "./config/loadEnv";
import { createDb } from "./db/client";
import { createDrizzleCommentRepository } from "./repositories/commentRepository";
import { createAuthService } from "./services/authService";
import { createCommentService } from "./services/commentService";
import { createContentService } from "./services/contentService";
import { createGithubService } from "./services/githubService";
import { createTurnstileService } from "./services/turnstileService";

loadLocalEnv();

const config = loadConfig();
const commentService = config.databaseUrl
  ? createCommentService(createDrizzleCommentRepository(createDb(config)), {
      hashSalt: config.hashSalt,
    })
  : undefined;
const turnstileService = config.turnstileSecretKey
  ? createTurnstileService(config.turnstileSecretKey)
  : undefined;
const authService =
  config.adminPasswordHash && config.jwtSecret
    ? createAuthService({
        adminPasswordHash: config.adminPasswordHash,
        jwtSecret: config.jwtSecret,
      })
    : undefined;
const contentService =
  authService && config.githubToken && config.githubRepo
    ? createContentService({
        github: createGithubService({
          token: config.githubToken,
          repo: config.githubRepo,
          branch: config.githubBranch,
          ...(config.githubApiBaseUrl ? { apiBaseUrl: config.githubApiBaseUrl } : {}),
        }),
        contentBase: config.contentBase,
        repo: config.githubRepo,
        branch: config.githubBranch,
      })
    : undefined;
const app = createApp({
  allowedOrigins: config.allowedOrigins,
  authService,
  commentService,
  contentService,
  turnstileService,
});

serve({
  fetch: app.fetch,
  hostname: "0.0.0.0",
  port: config.port,
});

console.info(`comment-api listening on http://0.0.0.0:${config.port}`);