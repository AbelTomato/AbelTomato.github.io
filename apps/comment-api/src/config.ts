import { z } from "zod";

const githubRepoPattern = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;

function normalizeContentBase(value: string) {
  return value
    .trim()
    .replace(/\\/g, "/")
    .replace(/^\.\//, "")
    .replace(/\/+$/g, "");
}

function isSafeRelativePath(value: string) {
  if (!value || value.startsWith("/") || value.startsWith(".")) {
    return false;
  }

  return value.split("/").every((segment) => segment !== "" && segment !== "." && segment !== "..");
}

const configSchema = z
  .object({
    port: z.coerce.number().int().min(1).max(65535).default(8787),
    nodeEnv: z.string().default("development"),
    databaseUrl: z.string().url().optional(),
    hyperdriveConnectionString: z.string().url().optional(),
    adminPasswordHash: z.string().length(64).optional(),
    jwtSecret: z.string().min(32).optional(),
    allowedOrigins: z
      .string()
      .default("http://localhost:4321")
      .transform((value) =>
        value
          .split(",")
          .map((origin) => origin.trim())
          .filter(Boolean),
      ),
    turnstileSecretKey: z.string().min(1).optional(),
    hashSalt: z.string().min(16).optional(),
    githubToken: z.string().min(1).optional(),
    githubRepo: z.string().regex(githubRepoPattern, "GITHUB_REPO must use owner/name format").optional(),
    githubBranch: z.string().trim().min(1).default("main"),
    githubApiBaseUrl: z
      .string()
      .trim()
      .url("GITHUB_API_BASE_URL must be a valid URL")
      .transform((value) => value.replace(/\/+$/g, ""))
      .refine(
        (value) => value.startsWith("https://") || value.startsWith("http://"),
        "GITHUB_API_BASE_URL must use http or https",
      )
      .optional(),
    contentBase: z.string().default("src/content/blog").transform(normalizeContentBase),
  })
  .superRefine((config, context) => {
    if ((config.databaseUrl || config.hyperdriveConnectionString) && !config.hashSalt) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["hashSalt"],
        message:
          "COMMENT_HASH_SALT is required when DATABASE_URL or HYPERDRIVE_CONNECTION_STRING is configured",
      });
    }

    if (config.hyperdriveConnectionString && config.databaseUrl) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["hyperdriveConnectionString"],
        message: "DATABASE_URL and HYPERDRIVE_CONNECTION_STRING cannot be configured together",
      });
    }

    if (Boolean(config.githubToken) !== Boolean(config.githubRepo)) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: [config.githubToken ? "githubRepo" : "githubToken"],
        message: "GITHUB_TOKEN and GITHUB_REPO must be configured together",
      });
    }

    if (!isSafeRelativePath(config.contentBase)) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["contentBase"],
        message: "CONTENT_BASE must be a relative path inside the repository",
      });
    }
  });

export type AppConfig = z.infer<typeof configSchema>;

export type ConfigEnv = Record<string, string | undefined>;

export function loadConfig(env: ConfigEnv = process.env): AppConfig {
  return configSchema.parse({
    port: env.PORT,
    nodeEnv: env.NODE_ENV,
    databaseUrl: env.DATABASE_URL,
    hyperdriveConnectionString: env.HYPERDRIVE_CONNECTION_STRING,
    adminPasswordHash: env.COMMENT_ADMIN_PASSWORD_HASH,
    jwtSecret: env.COMMENT_JWT_SECRET,
    allowedOrigins: env.COMMENT_ALLOWED_ORIGINS,
    turnstileSecretKey: env.TURNSTILE_SECRET_KEY,
    hashSalt: env.COMMENT_HASH_SALT,
    githubToken: env.GITHUB_TOKEN,
    githubRepo: env.GITHUB_REPO,
    githubBranch: env.GITHUB_BRANCH,
    githubApiBaseUrl: env.GITHUB_API_BASE_URL,
    contentBase: env.CONTENT_BASE,
  });
}
