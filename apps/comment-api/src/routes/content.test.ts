import { describe, expect, it, vi } from "vitest";

import { createApp } from "../app";
import type { AuthService } from "../services/authService";
import type { ContentService } from "../services/contentService";
import { GithubError } from "../services/githubService";
import { ContentValidationError } from "../validation/contentSchemas";

function createMockAuthService(overrides: Partial<AuthService> = {}): AuthService {
  return {
    login: vi.fn().mockResolvedValue("admin-token"),
    verifyToken: vi.fn().mockResolvedValue(true),
    ...overrides,
  };
}

function createMockContentService(
  overrides: Partial<ContentService> = {},
): ContentService {
  return {
    getMeta: vi.fn().mockResolvedValue({
      years: ["2026", "2025"],
      columns: [{ slug: "essays", title: "随笔", description: "随笔专栏", order: 2 }],
    }),
    listPosts: vi.fn().mockResolvedValue([]),
    getPost: vi.fn().mockResolvedValue({
      path: "src/content/blog/2026/demo/index.md",
      year: "2026",
      slug: "demo",
      format: "md",
      sha: "file-sha",
      frontmatter: {
        title: "示例文章",
        description: "摘要",
        pubDate: "2026-12-27T10:00:00+08:00",
        draft: true,
        author: "AbelTomato",
        comments: true,
      },
      frontmatterRaw: "title: 示例文章",
      body: "正文",
      raw: "---\ntitle: 示例文章\n---\n\n正文\n",
      images: [],
    }),
    savePost: vi.fn().mockResolvedValue({
      path: "src/content/blog/2026/demo/index.md",
      year: "2026",
      slug: "demo",
      format: "md",
      sha: "blob-sha",
      commitSha: "commit-sha",
    }),
    uploadAsset: vi.fn().mockResolvedValue({
      ref: "./abc-demo.png",
      filename: "abc-demo.png",
      path: "src/content/blog/2026/demo/abc-demo.png",
      sha: "asset-sha",
      commitSha: "commit-sha",
    }),
    ...overrides,
  };
}

function createTestApp(contentService?: ContentService) {
  return createApp({
    authService: createMockAuthService(),
    contentService: contentService ?? createMockContentService(),
  });
}

const authHeaders = { authorization: "Bearer admin-token" };

describe("content route", () => {
  it("requires admin authorization for all content endpoints", async () => {
    const contentService = createMockContentService();
    const app = createTestApp(contentService);

    const responses = await Promise.all([
      app.request("/api/admin/content/meta"),
      app.request("/api/admin/content/posts"),
      app.request("/api/admin/content/posts/src/content/blog/2026/demo/index.md"),
      app.request("/api/admin/content/posts", {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({}),
      }),
      app.request("/api/admin/content/assets", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({}),
      }),
    ]);

    for (const response of responses) {
      expect(response.status).toBe(401);
    }
    expect(contentService.listPosts).not.toHaveBeenCalled();
    expect(contentService.savePost).not.toHaveBeenCalled();
    expect(contentService.uploadAsset).not.toHaveBeenCalled();
  });

  it("is not mounted when content service is not configured", async () => {
    const app = createApp({
      authService: createMockAuthService(),
      commentService: {
        listApprovedByPostSlug: vi.fn(),
        listByStatus: vi.fn(),
        createPending: vi.fn(),
        updateStatus: vi.fn(),
      },
    });

    const response = await app.request("/api/admin/content/meta", {
      headers: authHeaders,
    });

    expect(response.status).toBe(404);
    await expect(response.json()).resolves.toEqual({
      error: { code: "NOT_FOUND", message: "请求的资源不存在" },
    });
  });

  it("keeps admin login working alongside the content route", async () => {
    const app = createTestApp();

    const response = await app.request("/api/admin/login", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ password: "secret" }),
    });

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({ token: "admin-token" });
  });

  it("returns content meta", async () => {
    const app = createTestApp();

    const response = await app.request("/api/admin/content/meta", {
      headers: authHeaders,
    });

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({
      years: ["2026", "2025"],
      columns: [{ slug: "essays", title: "随笔", description: "随笔专栏", order: 2 }],
    });
  });

  it("lists posts", async () => {
    const contentService = createMockContentService({
      listPosts: vi.fn().mockResolvedValue([
        {
          path: "src/content/blog/2026/demo/index.md",
          year: "2026",
          slug: "demo",
          title: "示例文章",
          description: "摘要",
          pubDate: "2026-12-27T10:00:00+08:00",
          tags: ["astro"],
          draft: true,
          format: "md",
        },
      ]),
    });
    const app = createTestApp(contentService);

    const response = await app.request("/api/admin/content/posts", {
      headers: authHeaders,
    });

    expect(response.status).toBe(200);
    const body = (await response.json()) as { posts: Array<{ path: string }> };
    expect(body.posts).toHaveLength(1);
    expect(body.posts[0]?.path).toBe("src/content/blog/2026/demo/index.md");
  });

  it("returns a single post and decodes the wildcard path", async () => {
    const contentService = createMockContentService();
    const app = createTestApp(contentService);

    const response = await app.request(
      "/api/admin/content/posts/src/content/blog/2026/%E4%B8%AD%E6%96%87%E6%A0%87%E9%A2%98/index.md",
      { headers: authHeaders },
    );

    expect(response.status).toBe(200);
    expect(contentService.getPost).toHaveBeenCalledWith(
      "src/content/blog/2026/中文标题/index.md",
    );
    await expect(response.json()).resolves.toMatchObject({
      path: "src/content/blog/2026/demo/index.md",
      sha: "file-sha",
    });
  });

  it("rejects invalid post paths", async () => {
    const contentService = createMockContentService({
      getPost: vi
        .fn()
        .mockRejectedValue(new ContentValidationError("文章路径不合法")),
    });
    const app = createTestApp(contentService);

    const response = await app.request(
      "/api/admin/content/posts/src/content/blog/%2e%2e/%2e%2e/secrets.md",
      { headers: authHeaders },
    );

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toEqual({
      error: { code: "BAD_REQUEST", message: "文章路径不合法" },
    });
  });

  it("saves a post through PUT /posts", async () => {
    const contentService = createMockContentService();
    const app = createTestApp(contentService);
    const payload = {
      slug: "demo",
      year: "2026",
      frontmatter: { title: "示例文章" },
      body: "正文",
      baseSha: "old-sha",
    };

    const response = await app.request("/api/admin/content/posts", {
      method: "PUT",
      headers: { ...authHeaders, "content-type": "application/json" },
      body: JSON.stringify(payload),
    });

    expect(response.status).toBe(200);
    expect(contentService.savePost).toHaveBeenCalledWith(payload);
    await expect(response.json()).resolves.toMatchObject({
      path: "src/content/blog/2026/demo/index.md",
      sha: "blob-sha",
      commitSha: "commit-sha",
    });
  });

  it("returns 400 when the save body is not valid JSON", async () => {
    const contentService = createMockContentService();
    const app = createTestApp(contentService);

    const response = await app.request("/api/admin/content/posts", {
      method: "PUT",
      headers: { ...authHeaders, "content-type": "application/json" },
      body: "{invalid",
    });

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toEqual({
      error: { code: "BAD_REQUEST", message: "请求体必须是合法 JSON" },
    });
    expect(contentService.savePost).not.toHaveBeenCalled();
  });

  it("maps content validation errors to 400", async () => {
    const contentService = createMockContentService({
      savePost: vi
        .fn()
        .mockRejectedValue(
          new ContentValidationError("文章校验失败：标题不能为空"),
        ),
    });
    const app = createTestApp(contentService);

    const response = await app.request("/api/admin/content/posts", {
      method: "PUT",
      headers: { ...authHeaders, "content-type": "application/json" },
      body: JSON.stringify({}),
    });

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toEqual({
      error: { code: "BAD_REQUEST", message: "文章校验失败：标题不能为空" },
    });
  });

  it("maps GitHub errors to HTTP responses", async () => {
    const cases: Array<{
      kind: ConstructorParameters<typeof GithubError>[0];
      status: number;
      code: string;
    }> = [
      { kind: "conflict", status: 409, code: "CONFLICT" },
      { kind: "not_found", status: 404, code: "NOT_FOUND" },
      { kind: "rate_limited", status: 429, code: "RATE_LIMITED" },
      { kind: "validation_failed", status: 400, code: "BAD_REQUEST" },
      { kind: "unauthorized", status: 502, code: "BAD_GATEWAY" },
      { kind: "forbidden", status: 502, code: "BAD_GATEWAY" },
      { kind: "unavailable", status: 502, code: "BAD_GATEWAY" },
    ];

    for (const testCase of cases) {
      const contentService = createMockContentService({
        savePost: vi.fn().mockRejectedValue(
          new GithubError(testCase.kind, "GitHub 操作失败", {
            operation: "commitChanges",
          }),
        ),
      });
      const app = createTestApp(contentService);

      const response = await app.request("/api/admin/content/posts", {
        method: "PUT",
        headers: { ...authHeaders, "content-type": "application/json" },
        body: JSON.stringify({}),
      });

      expect(response.status).toBe(testCase.status);
      await expect(response.json()).resolves.toEqual({
        error: { code: testCase.code, message: "GitHub 操作失败" },
      });
    }
  });

  it("rethrows unexpected errors as generic 500", async () => {
    const consoleErrorSpy = vi
      .spyOn(console, "error")
      .mockImplementation(() => {});
    const contentService = createMockContentService({
      listPosts: vi.fn().mockRejectedValue(new Error("boom")),
    });
    const app = createTestApp(contentService);

    const response = await app.request("/api/admin/content/posts", {
      headers: authHeaders,
    });

    expect(response.status).toBe(500);
    await expect(response.json()).resolves.toEqual({
      error: { code: "INTERNAL_SERVER_ERROR", message: "服务器内部错误" },
    });
    consoleErrorSpy.mockRestore();
  });

  it("uploads an asset through POST /assets", async () => {
    const contentService = createMockContentService();
    const app = createTestApp(contentService);
    const payload = {
      path: "src/content/blog/2026/demo/index.md",
      filename: "demo.png",
      contentType: "image/png",
      dataBase64: "aGVsbG8=",
    };

    const response = await app.request("/api/admin/content/assets", {
      method: "POST",
      headers: { ...authHeaders, "content-type": "application/json" },
      body: JSON.stringify(payload),
    });

    expect(response.status).toBe(201);
    expect(contentService.uploadAsset).toHaveBeenCalledWith(payload);
    await expect(response.json()).resolves.toMatchObject({
      ref: "./abc-demo.png",
      sha: "asset-sha",
    });
  });

  it("maps asset validation errors to 400", async () => {
    const contentService = createMockContentService({
      uploadAsset: vi
        .fn()
        .mockRejectedValue(
          new ContentValidationError("不支持的图片类型，仅支持 PNG、JPEG、WebP、GIF"),
        ),
    });
    const app = createTestApp(contentService);

    const response = await app.request("/api/admin/content/assets", {
      method: "POST",
      headers: { ...authHeaders, "content-type": "application/json" },
      body: JSON.stringify({}),
    });

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toEqual({
      error: {
        code: "BAD_REQUEST",
        message: "不支持的图片类型，仅支持 PNG、JPEG、WebP、GIF",
      },
    });
  });

  it("allows PUT in CORS preflight for the content origin", async () => {
    const app = createTestApp();

    const response = await app.request("/api/admin/content/posts", {
      method: "OPTIONS",
      headers: { origin: "http://localhost:4321" },
    });

    expect(response.status).toBe(204);
    expect(response.headers.get("access-control-allow-origin")).toBe(
      "http://localhost:4321",
    );
    expect(response.headers.get("access-control-allow-methods")).toContain("PUT");
  });

  it("rate limits write requests to content endpoints", async () => {
    const contentService = createMockContentService();
    const app = createTestApp(contentService);

    for (let index = 0; index < 60; index += 1) {
      const response = await app.request("/api/admin/content/posts", {
        method: "PUT",
        headers: { ...authHeaders, "content-type": "application/json" },
        body: JSON.stringify({}),
      });
      expect(response.status).toBe(200);
    }

    const limited = await app.request("/api/admin/content/posts", {
      method: "PUT",
      headers: { ...authHeaders, "content-type": "application/json" },
      body: JSON.stringify({}),
    });

    expect(limited.status).toBe(429);
    await expect(limited.json()).resolves.toEqual({
      error: { code: "RATE_LIMITED", message: "请求过于频繁，请稍后再试" },
    });
  });
});
