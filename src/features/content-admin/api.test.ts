import { afterEach, describe, expect, it, vi } from "vitest";

import { AdminApiError } from "../admin/http";
import { fetchMeta, fetchPost, fetchPosts, savePost, uploadAsset } from "./api";
import type { AdminPostDetail, AdminPostSummary, SavePostInput } from "./types";

function jsonResponse(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json" },
  });
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("fetchMeta", () => {
  it("请求元数据接口并返回年份与专栏", async () => {
    const meta = {
      years: ["2026", "2025"],
      columns: [
        { slug: "frontend", title: "前端学习", description: "", order: 1 },
      ],
    };
    const fetchMock = vi.fn(async () => jsonResponse(meta));
    vi.stubGlobal("fetch", fetchMock);

    await expect(fetchMeta("token-1")).resolves.toEqual(meta);

    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url.endsWith("/api/admin/content/meta")).toBe(true);
    expect(init.method).toBeUndefined();
    expect(init.headers).toEqual({ authorization: "Bearer token-1" });
  });

  it("响应缺少字段时返回空数组", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => jsonResponse({})));

    await expect(fetchMeta("token-1")).resolves.toEqual({ years: [], columns: [] });
  });

  it("鉴权失败时抛出带状态码的错误", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => jsonResponse({ error: { message: "请先登录" } }, 401)),
    );

    await expect(fetchMeta("bad")).rejects.toMatchObject({
      name: "AdminApiError",
      message: "请先登录",
      status: 401,
    });
  });
});

describe("fetchPosts", () => {
  it("请求文章列表", async () => {
    const posts: AdminPostSummary[] = [
      {
        path: "src/content/blog/2026/demo/index.md",
        year: "2026",
        slug: "demo",
        title: "示例",
        description: "摘要",
        pubDate: "2026-12-28T12:00:00+08:00",
        tags: ["前端"],
        draft: true,
        format: "md",
      },
    ];
    const fetchMock = vi.fn(async () => jsonResponse({ posts }));
    vi.stubGlobal("fetch", fetchMock);

    await expect(fetchPosts("token-1")).resolves.toEqual(posts);

    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url.endsWith("/api/admin/content/posts")).toBe(true);
    expect(init.headers).toEqual({ authorization: "Bearer token-1" });
  });

  it("响应缺少 posts 时返回空数组", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => jsonResponse({})));

    await expect(fetchPosts("token-1")).resolves.toEqual([]);
  });
});

describe("fetchPost", () => {
  it("对文章路径做 URL 编码后请求详情", async () => {
    const detail = {
      path: "src/content/blog/2026/最大流 算法/index.md",
      year: "2026",
      slug: "最大流 算法",
      format: "md",
      sha: "abc123",
      frontmatter: {
        title: "最大流",
        description: "摘要",
        pubDate: "2026-12-28T12:00:00+08:00",
        draft: false,
        author: "AbelTomato",
        comments: true,
      },
      frontmatterRaw: "title: 最大流",
      body: "正文",
      raw: "---\ntitle: 最大流\n---\n正文",
      images: [],
    } satisfies AdminPostDetail;
    const fetchMock = vi.fn(async () => jsonResponse(detail));
    vi.stubGlobal("fetch", fetchMock);

    await expect(fetchPost("token-1", detail.path)).resolves.toEqual(detail);

    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toContain("/api/admin/content/posts/src/content/blog/2026/");
    expect(url).toContain("%E6%9C%80%E5%A4%A7%E6%B5%81%20%E7%AE%97%E6%B3%95/index.md");
    expect(url).not.toContain(" ");
    expect(init.headers).toEqual({ authorization: "Bearer token-1" });
  });

  it("响应结构无效时抛出 502 错误", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => jsonResponse({ path: "x" })));

    await expect(fetchPost("token-1", "a/b/index.md")).rejects.toMatchObject({
      name: "AdminApiError",
      message: "文章详情响应无效",
      status: 502,
    });
  });
});

describe("savePost", () => {
  const input: SavePostInput = {
    slug: "demo",
    year: "2026",
    frontmatter: {
      title: "示例",
      description: "摘要",
      pubDate: "2026-12-28T12:00:00+08:00",
      draft: true,
    },
    body: "正文",
  };

  it("以 PUT 提交 JSON 并返回保存结果", async () => {
    const result = {
      path: "src/content/blog/2026/demo/index.md",
      year: "2026",
      slug: "demo",
      format: "md",
      sha: "blob-sha",
      commitSha: "commit-sha",
    };
    const fetchMock = vi.fn(async () => jsonResponse(result));
    vi.stubGlobal("fetch", fetchMock);

    await expect(savePost("token-1", input)).resolves.toEqual(result);

    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url.endsWith("/api/admin/content/posts")).toBe(true);
    expect(init.method).toBe("PUT");
    expect(init.headers).toEqual({
      authorization: "Bearer token-1",
      "content-type": "application/json",
    });
    expect(init.body).toBe(JSON.stringify(input));
  });

  it("服务端冲突时透传 409 错误", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => jsonResponse({ error: { message: "文章已被外部修改" } }, 409)),
    );

    await expect(savePost("token-1", input)).rejects.toMatchObject({
      name: "AdminApiError",
      message: "文章已被外部修改",
      status: 409,
    });
  });

  it("响应缺少 path 时抛出 502 错误", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => jsonResponse({ sha: "x" })));

    await expect(savePost("token-1", input)).rejects.toBeInstanceOf(AdminApiError);
  });
});

describe("uploadAsset", () => {
  const input = {
    path: "src/content/blog/2026/demo/index.md",
    filename: "photo.webp",
    contentType: "image/webp",
    dataBase64: "AAAA",
  };

  it("以 POST 上传图片并接受 201 响应", async () => {
    const result = {
      ref: "./abc-photo.webp",
      filename: "abc-photo.webp",
      path: "src/content/blog/2026/demo/abc-photo.webp",
      sha: "blob-sha",
      commitSha: "commit-sha",
    };
    const fetchMock = vi.fn(async () => jsonResponse(result, 201));
    vi.stubGlobal("fetch", fetchMock);

    await expect(uploadAsset("token-1", input)).resolves.toEqual(result);

    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url.endsWith("/api/admin/content/assets")).toBe(true);
    expect(init.method).toBe("POST");
    expect(init.headers).toEqual({
      authorization: "Bearer token-1",
      "content-type": "application/json",
    });
    expect(init.body).toBe(JSON.stringify(input));
  });

  it("响应缺少 ref 时抛出 502 错误", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => jsonResponse({}, 201)));

    await expect(uploadAsset("token-1", input)).rejects.toMatchObject({
      message: "上传响应无效",
      status: 502,
    });
  });
});
