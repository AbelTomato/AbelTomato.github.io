import { createApp } from "./app";
import { loadConfig, type ConfigEnv } from "./config";
import { createDb } from "./db/client";
import { createDrizzleCommentRepository } from "./repositories/commentRepository";
import { createAuthService } from "./services/authService";
import { createCommentService } from "./services/commentService";
import { createContentService } from "./services/contentService";
import { createGithubService } from "./services/githubService";
import { createTurnstileService } from "./services/turnstileService";

interface WorkerEnv {
  PORT?: string;
  NODE_ENV?: string;
  DATABASE_URL?: string;
  HYPERDRIVE_CONNECTION_STRING?: string;
  COMMENT_ADMIN_PASSWORD_HASH?: string;
  COMMENT_JWT_SECRET?: string;
  COMMENT_ALLOWED_ORIGINS?: string;
  TURNSTILE_SECRET_KEY?: string;
  COMMENT_HASH_SALT?: string;
  GITHUB_TOKEN?: string;
  GITHUB_REPO?: string;
  GITHUB_BRANCH?: string;
  GITHUB_API_BASE_URL?: string;
  CONTENT_BASE?: string;
  HYPERDRIVE?: {
    connectionString: string;
  };
}

function getApp(env: WorkerEnv) {
  const config = loadConfig({
    PORT: env.PORT,
    NODE_ENV: env.NODE_ENV,
    DATABASE_URL: env.DATABASE_URL,
    HYPERDRIVE_CONNECTION_STRING:
      env.HYPERDRIVE_CONNECTION_STRING ?? env.HYPERDRIVE?.connectionString,
    COMMENT_ADMIN_PASSWORD_HASH: env.COMMENT_ADMIN_PASSWORD_HASH,
    COMMENT_JWT_SECRET: env.COMMENT_JWT_SECRET,
    COMMENT_ALLOWED_ORIGINS: env.COMMENT_ALLOWED_ORIGINS,
    TURNSTILE_SECRET_KEY: env.TURNSTILE_SECRET_KEY,
    COMMENT_HASH_SALT: env.COMMENT_HASH_SALT,
    GITHUB_TOKEN: env.GITHUB_TOKEN,
    GITHUB_REPO: env.GITHUB_REPO,
    GITHUB_BRANCH: env.GITHUB_BRANCH,
    GITHUB_API_BASE_URL: env.GITHUB_API_BASE_URL,
    CONTENT_BASE: env.CONTENT_BASE,
  });

  const databaseConnectionString =
    config.hyperdriveConnectionString ?? config.databaseUrl;
  const commentService = databaseConnectionString
    ? createCommentService(
        createDrizzleCommentRepository(
          createDb({
            databaseUrl: config.databaseUrl,
            hyperdriveConnectionString: config.hyperdriveConnectionString,
          }),
        ),
        {
          hashSalt: config.hashSalt,
        },
      )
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

  return createApp({
    allowedOrigins: config.allowedOrigins,
    authService,
    commentService,
    contentService,
    turnstileService,
  });
}

export default {
  fetch(request: Request, env: WorkerEnv) {
    return getApp(env).fetch(request);
  },
};