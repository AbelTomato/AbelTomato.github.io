import { beforeEach, describe, expect, it, vi } from "vitest";

const createAppMock = vi.hoisted(() => vi.fn());
const loadConfigMock = vi.hoisted(() => vi.fn());
const createDbMock = vi.hoisted(() => vi.fn());
const createRepositoryMock = vi.hoisted(() => vi.fn());
const createCommentServiceMock = vi.hoisted(() => vi.fn());
const createContentServiceMock = vi.hoisted(() => vi.fn());
const createGithubServiceMock = vi.hoisted(() => vi.fn());
const createAuthServiceMock = vi.hoisted(() => vi.fn());
const createTurnstileServiceMock = vi.hoisted(() => vi.fn());

vi.mock("./app", () => ({
  createApp: createAppMock,
}));

vi.mock("./config", () => ({
  loadConfig: loadConfigMock,
}));

vi.mock("./db/client", () => ({
  createDb: createDbMock,
}));

vi.mock("./repositories/commentRepository", () => ({
  createDrizzleCommentRepository: createRepositoryMock,
}));

vi.mock("./services/commentService", () => ({
  createCommentService: createCommentServiceMock,
}));

vi.mock("./services/contentService", () => ({
  createContentService: createContentServiceMock,
}));

vi.mock("./services/githubService", () => ({
  createGithubService: createGithubServiceMock,
}));

vi.mock("./services/authService", () => ({
  createAuthService: createAuthServiceMock,
}));

vi.mock("./services/turnstileService", () => ({
  createTurnstileService: createTurnstileServiceMock,
}));

function baseConfig(overrides: Record<string, unknown> = {}) {
  return {
    port: 8787,
    nodeEnv: "production",
    databaseUrl: "postgres://user:pass@localhost:5432/comment_api",
    hyperdriveConnectionString: undefined,
    adminPasswordHash: "2bb80d537b1da3e38bd30361aa855686bde0ba0a31199529c70f4b5f3a3705b0",
    jwtSecret: "12345678901234567890123456789012",
    allowedOrigins: ["https://abeltomato.github.io"],
    turnstileSecretKey: "turnstile-secret",
    hashSalt: "1234567890abcdef",
    githubToken: undefined,
    githubRepo: undefined,
    githubBranch: "main",
    contentBase: "src/content/blog",
    ...overrides,
  };
}

describe("worker", () => {
  beforeEach(() => {
    vi.resetModules();
    vi.clearAllMocks();

    loadConfigMock.mockReturnValue(baseConfig());

    createDbMock.mockReturnValue({ db: true });
    createRepositoryMock.mockReturnValue({ repo: true });
    createCommentServiceMock.mockReturnValue({ service: true });
    createContentServiceMock.mockReturnValue({ content: true });
    createGithubServiceMock.mockReturnValue({ github: true });
    createAuthServiceMock.mockReturnValue({ auth: true });
    createTurnstileServiceMock.mockReturnValue({ turnstile: true });
    createAppMock.mockImplementation(() => ({
      fetch: vi.fn().mockResolvedValue(new Response("ok")),
    }));
  });

  it("creates a fresh database client for each request", async () => {
    const worker = await import("./worker");

    await worker.default.fetch(new Request("https://example.com/one"), {});
    await worker.default.fetch(new Request("https://example.com/two"), {});

    expect(createDbMock).toHaveBeenCalledTimes(2);
    expect(createAppMock).toHaveBeenCalledTimes(2);
    expect(createRepositoryMock).toHaveBeenCalledTimes(2);
    expect(createCommentServiceMock).toHaveBeenCalledTimes(2);
    expect(createAuthServiceMock).toHaveBeenCalledTimes(2);
    expect(createTurnstileServiceMock).toHaveBeenCalledTimes(2);
    expect(createGithubServiceMock).not.toHaveBeenCalled();
    expect(createContentServiceMock).not.toHaveBeenCalled();
    expect(createAppMock).toHaveBeenCalledWith(
      expect.objectContaining({ contentService: undefined }),
    );
  });

  it("creates the content service when GitHub credentials are configured", async () => {
    loadConfigMock.mockReturnValue(
      baseConfig({
        githubToken: "github-token",
        githubRepo: "AbelTomato/AbelTomato.github.io",
        githubBranch: "main",
        contentBase: "src/content/blog",
      }),
    );
    const worker = await import("./worker");

    await worker.default.fetch(new Request("https://example.com/one"), {});

    expect(createGithubServiceMock).toHaveBeenCalledWith({
      token: "github-token",
      repo: "AbelTomato/AbelTomato.github.io",
      branch: "main",
    });
    expect(createContentServiceMock).toHaveBeenCalledWith({
      github: { github: true },
      contentBase: "src/content/blog",
      repo: "AbelTomato/AbelTomato.github.io",
      branch: "main",
    });
    expect(createAppMock).toHaveBeenCalledWith(
      expect.objectContaining({ contentService: { content: true } }),
    );
  });

  it("passes the custom GitHub API base URL when configured", async () => {
    loadConfigMock.mockReturnValue(
      baseConfig({
        githubToken: "github-token",
        githubRepo: "AbelTomato/AbelTomato.github.io",
        githubApiBaseUrl: "http://127.0.0.1:4010",
      }),
    );
    const worker = await import("./worker");

    await worker.default.fetch(new Request("https://example.com/one"), {});

    expect(createGithubServiceMock).toHaveBeenCalledWith({
      token: "github-token",
      repo: "AbelTomato/AbelTomato.github.io",
      branch: "main",
      apiBaseUrl: "http://127.0.0.1:4010",
    });
  });

  it("skips the content service when admin auth is not configured", async () => {
    loadConfigMock.mockReturnValue(
      baseConfig({
        adminPasswordHash: undefined,
        jwtSecret: undefined,
        githubToken: "github-token",
        githubRepo: "AbelTomato/AbelTomato.github.io",
      }),
    );
    const worker = await import("./worker");

    await worker.default.fetch(new Request("https://example.com/one"), {});

    expect(createGithubServiceMock).not.toHaveBeenCalled();
    expect(createContentServiceMock).not.toHaveBeenCalled();
    expect(createAppMock).toHaveBeenCalledWith(
      expect.objectContaining({
        authService: undefined,
        contentService: undefined,
      }),
    );
  });
});
