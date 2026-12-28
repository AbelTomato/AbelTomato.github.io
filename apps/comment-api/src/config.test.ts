import { describe, expect, it } from "vitest";

import { loadConfig } from "./config";

const validAdminPasswordHash =
  "2bb80d537b1da3e38bd30361aa855686bde0ba0a31199529c70f4b5f3a3705b0";

describe("loadConfig", () => {
  it("uses defaults when optional values are missing", () => {
    expect(loadConfig({})).toEqual({
      port: 8787,
      nodeEnv: "development",
      databaseUrl: undefined,
      hyperdriveConnectionString: undefined,
      adminPasswordHash: undefined,
      jwtSecret: undefined,
      allowedOrigins: ["http://localhost:4321"],
      turnstileSecretKey: undefined,
      hashSalt: undefined,
      githubToken: undefined,
      githubRepo: undefined,
      githubBranch: "main",
      githubApiBaseUrl: undefined,
      contentBase: "src/content/blog",
    });
  });

  it("parses a custom port and all optional values", () => {
    expect(
      loadConfig({
        PORT: "3001",
        NODE_ENV: "test",
        DATABASE_URL: "postgres://user:pass@localhost:5432/comment_api",
        HYPERDRIVE_CONNECTION_STRING: undefined,
        COMMENT_ADMIN_PASSWORD_HASH: validAdminPasswordHash,
        COMMENT_JWT_SECRET: "12345678901234567890123456789012",
        COMMENT_ALLOWED_ORIGINS:
          "https://abeltomato.github.io, https://abel-tomato-github-io.vercel.app, https://abeltomato-blog.vercel.app, http://localhost:4321",
        TURNSTILE_SECRET_KEY: "secret",
        COMMENT_HASH_SALT: "1234567890abcdef",
        GITHUB_TOKEN: "github_pat_example",
        GITHUB_REPO: "AbelTomato/AbelTomato.github.io",
        GITHUB_BRANCH: "content-preview",
        GITHUB_API_BASE_URL: "http://127.0.0.1:4010/api/",
        CONTENT_BASE: "./src/content/blog/",
      }),
    ).toEqual({
      port: 3001,
      nodeEnv: "test",
      databaseUrl: "postgres://user:pass@localhost:5432/comment_api",
      hyperdriveConnectionString: undefined,
      adminPasswordHash: validAdminPasswordHash,
      jwtSecret: "12345678901234567890123456789012",
      allowedOrigins: [
        "https://abeltomato.github.io",
        "https://abel-tomato-github-io.vercel.app",
        "https://abeltomato-blog.vercel.app",
        "http://localhost:4321",
      ],
      turnstileSecretKey: "secret",
      hashSalt: "1234567890abcdef",
      githubToken: "github_pat_example",
      githubRepo: "AbelTomato/AbelTomato.github.io",
      githubBranch: "content-preview",
      githubApiBaseUrl: "http://127.0.0.1:4010/api",
      contentBase: "src/content/blog",
    });
  });

  it("normalizes the content base path", () => {
    expect(loadConfig({ CONTENT_BASE: "  ./src/content/blog/  " }).contentBase).toBe(
      "src/content/blog",
    );
    expect(loadConfig({ CONTENT_BASE: "src\\content\\blog\\" }).contentBase).toBe(
      "src/content/blog",
    );
  });

  it("requires github token and repo to be configured together", () => {
    expect(() => loadConfig({ GITHUB_TOKEN: "github_pat_example" })).toThrow();
    expect(() =>
      loadConfig({ GITHUB_REPO: "AbelTomato/AbelTomato.github.io" }),
    ).toThrow();
  });

  it("rejects an invalid github repo format", () => {
    expect(() =>
      loadConfig({
        GITHUB_TOKEN: "github_pat_example",
        GITHUB_REPO: "AbelTomato",
      }),
    ).toThrow();
    expect(() =>
      loadConfig({
        GITHUB_TOKEN: "github_pat_example",
        GITHUB_REPO: "https://github.com/AbelTomato/AbelTomato.github.io",
      }),
    ).toThrow();
  });

  it("rejects an unsafe content base path", () => {
    for (const contentBase of [
      "",
      "   ",
      "/src/content/blog",
      "../secrets",
      "src/../secrets",
      "src/content/../../secrets",
      ".",
    ]) {
      expect(() => loadConfig({ CONTENT_BASE: contentBase })).toThrow();
    }
  });

  it("rejects an empty github branch", () => {
    expect(() =>
      loadConfig({
        GITHUB_TOKEN: "github_pat_example",
        GITHUB_REPO: "AbelTomato/AbelTomato.github.io",
        GITHUB_BRANCH: "   ",
      }),
    ).toThrow();
  });

  it("rejects an invalid github api base url", () => {
    for (const value of ["not-a-url", "ftp://example.com", "file:///tmp/github"]) {
      expect(() => loadConfig({ GITHUB_API_BASE_URL: value })).toThrow();
    }
  });

  it("rejects an invalid database url", () => {
    expect(() => loadConfig({ DATABASE_URL: "not-a-url" })).toThrow();
  });

  it("rejects an invalid port", () => {
    expect(() => loadConfig({ PORT: "70000" })).toThrow();
  });

  it("rejects a short jwt secret", () => {
    expect(() => loadConfig({ COMMENT_JWT_SECRET: "short" })).toThrow();
  });

  it("rejects a short hash salt", () => {
    expect(() => loadConfig({ COMMENT_HASH_SALT: "short" })).toThrow();
  });

  it("requires hash salt when database is configured", () => {
    expect(() =>
      loadConfig({
        DATABASE_URL: "postgres://user:pass@localhost:5432/comment_api",
      }),
    ).toThrow();
  });
});
