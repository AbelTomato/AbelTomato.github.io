import { describe, expect, it, vi } from "vitest";

import {
  createGithubService,
  GithubError,
  type FetchLike,
} from "./githubService";

const repo = "AbelTomato/AbelTomato.github.io";
const repoApi = `https://api.github.com/repos/${repo}`;
const baseOptions = {
  token: "github_pat_test",
  repo,
  branch: "main",
};

interface RecordedCall {
  url: string;
  path: string;
  method: string;
  headers: Record<string, string>;
  body: unknown;
}

function jsonResponse(
  body: unknown,
  status = 200,
  headers: Record<string, string> = {},
) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", ...headers },
  });
}

function createMockFetch(
  handler: (call: RecordedCall) => Response | Promise<Response>,
) {
  const calls: RecordedCall[] = [];
  const fetchImpl: FetchLike = async (url, init) => {
    const pathname = new URL(url).pathname + new URL(url).search;
    const call: RecordedCall = {
      url,
      path: pathname,
      method: init.method ?? "GET",
      headers: (init.headers ?? {}) as Record<string, string>,
      body: typeof init.body === "string" ? JSON.parse(init.body) : undefined,
    };
    calls.push(call);
    return handler(call);
  };

  return { calls, fetchImpl };
}

function expectGithubError(
  promise: Promise<unknown>,
  expected: { kind: string; operation?: string; status?: number },
) {
  return promise.then(
    () => {
      throw new Error("Expected GithubError to be thrown");
    },
    (error: unknown) => {
      expect(error).toBeInstanceOf(GithubError);
      const githubError = error as GithubError;
      expect(githubError.kind).toBe(expected.kind);
      if (expected.operation !== undefined) {
        expect(githubError.operation).toBe(expected.operation);
      }
      if (expected.status !== undefined) {
        expect(githubError.status).toBe(expected.status);
      }
      return githubError;
    },
  );
}

const textBase64 = (value: string) =>
  Buffer.from(value, "utf-8").toString("base64");

describe("githubService getTree", () => {
  it("reads the recursive tree with required GitHub headers", async () => {
    const { fetchImpl, calls } = createMockFetch(() =>
      jsonResponse({
        sha: "branch-tree",
        truncated: false,
        tree: [
          { path: "src/content/blog", type: "tree", sha: "tree-1" },
          {
            path: "src/content/blog/2026/demo/index.md",
            type: "blob",
            sha: "blob-1",
            size: 123,
          },
        ],
      }),
    );
    const service = createGithubService({ ...baseOptions, fetchImpl });

    await expect(service.getTree()).resolves.toEqual([
      { path: "src/content/blog", type: "tree", sha: "tree-1" },
      {
        path: "src/content/blog/2026/demo/index.md",
        type: "blob",
        sha: "blob-1",
        size: 123,
      },
    ]);

    expect(calls).toHaveLength(1);
    expect(calls[0].url).toBe(`${repoApi}/git/trees/main?recursive=1`);
    expect(calls[0].method).toBe("GET");
    expect(calls[0].headers).toMatchObject({
      Accept: "application/vnd.github+json",
      Authorization: "Bearer github_pat_test",
      "X-GitHub-Api-Version": "2022-11-28",
      "User-Agent": "abeltomato-content-admin",
    });
    expect(calls[0].headers["Content-Type"]).toBeUndefined();
    expect(calls[0].body).toBeUndefined();
  });

  it("supports reading a tree for an explicit ref", async () => {
    const { fetchImpl, calls } = createMockFetch(() =>
      jsonResponse({ tree: [] }),
    );
    const service = createGithubService({ ...baseOptions, fetchImpl });

    await expect(service.getTree("abc123")).resolves.toEqual([]);
    expect(calls[0].url).toBe(`${repoApi}/git/trees/abc123?recursive=1`);
  });

  it("rejects a truncated tree", async () => {
    const { fetchImpl } = createMockFetch(() =>
      jsonResponse({ tree: [], truncated: true }),
    );
    const service = createGithubService({ ...baseOptions, fetchImpl });

    await expectGithubError(service.getTree(), {
      kind: "unavailable",
      operation: "getTree",
    });
  });

  it("rejects malformed tree entries", async () => {
    const { fetchImpl } = createMockFetch(() =>
      jsonResponse({ tree: [{ path: "a.md", type: "blob" }] }),
    );
    const service = createGithubService({ ...baseOptions, fetchImpl });

    await expectGithubError(service.getTree(), {
      kind: "unavailable",
      operation: "getTree",
    });
  });
});

describe("githubService getFile", () => {
  it("decodes UTF-8 content from the contents API", async () => {
    const content = "---\ntitle: 示例文章\n---\n\n正文内容\n";
    const encoded = textBase64(content).replace(/(.{60})/g, "$1\n");
    const { fetchImpl, calls } = createMockFetch(() =>
      jsonResponse({
        type: "file",
        sha: "file-sha",
        size: Buffer.byteLength(content, "utf-8"),
        encoding: "base64",
        content: encoded,
      }),
    );
    const service = createGithubService({ ...baseOptions, fetchImpl });

    await expect(
      service.getFile("src/content/blog/2026/demo/index.md"),
    ).resolves.toEqual({
      path: "src/content/blog/2026/demo/index.md",
      sha: "file-sha",
      size: Buffer.byteLength(content, "utf-8"),
      text: content,
    });

    expect(calls[0].url).toBe(
      `${repoApi}/contents/src/content/blog/2026/demo/index.md?ref=main`,
    );
    expect(calls[0].headers.Authorization).toBe("Bearer github_pat_test");
  });

  it("encodes non-ASCII path segments", async () => {
    const { fetchImpl, calls } = createMockFetch(() =>
      jsonResponse({
        type: "file",
        sha: "file-sha",
        size: 2,
        encoding: "base64",
        content: textBase64("ok"),
      }),
    );
    const service = createGithubService({ ...baseOptions, fetchImpl });

    await service.getFile("src/content/blog/2026/中文 目录/index.md", "dev");

    expect(calls[0].url).toBe(
      `${repoApi}/contents/src/content/blog/2026/${encodeURIComponent("中文 目录")}/index.md?ref=dev`,
    );
  });

  it("falls back to the Git Blobs API for large files", async () => {
    const content = "large-file-content-中文";
    const { fetchImpl, calls } = createMockFetch((call) => {
      if (call.path.includes("/contents/")) {
        return jsonResponse({
          type: "file",
          sha: "large-sha",
          size: 2_000_000,
          encoding: "none",
          content: "",
        });
      }
      return jsonResponse({
        sha: "large-sha",
        size: Buffer.byteLength(content, "utf-8"),
        encoding: "base64",
        content: textBase64(content),
      });
    });
    const service = createGithubService({ ...baseOptions, fetchImpl });

    await expect(service.getFile("src/content/blog/2026/a/index.md")).resolves.toEqual({
      path: "src/content/blog/2026/a/index.md",
      sha: "large-sha",
      size: Buffer.byteLength(content, "utf-8"),
      text: content,
    });

    expect(calls).toHaveLength(2);
    expect(calls[1].url).toBe(`${repoApi}/git/blobs/large-sha`);
  });

  it("returns null when the file does not exist", async () => {
    const { fetchImpl, calls } = createMockFetch(() =>
      jsonResponse({ message: "Not Found" }, 404),
    );
    const service = createGithubService({ ...baseOptions, fetchImpl });

    await expect(
      service.getFile("src/content/blog/2026/missing/index.md"),
    ).resolves.toBeNull();
    expect(calls).toHaveLength(1);
  });

  it("rejects directory paths and unsafe paths", async () => {
    const directoryFetch = createMockFetch(() => jsonResponse([]));
    const service = createGithubService({
      ...baseOptions,
      fetchImpl: directoryFetch.fetchImpl,
    });

    await expectGithubError(
      service.getFile("src/content/blog/2026/demo"),
      { kind: "validation_failed", operation: "getFile" },
    );

    const unsafeFetch = createMockFetch(() => jsonResponse({}));
    const unsafeService = createGithubService({
      ...baseOptions,
      fetchImpl: unsafeFetch.fetchImpl,
    });

    await expectGithubError(unsafeService.getFile("../secret.md"), {
      kind: "validation_failed",
      operation: "getFile",
    });
    expect(unsafeFetch.calls).toHaveLength(0);
  });
});

describe("githubService getBlobTexts", () => {
  it("fetches multiple blobs in one GraphQL request", async () => {
    const { fetchImpl, calls } = createMockFetch(() =>
      jsonResponse({
        data: {
          repository: {
            b0: { oid: "sha-a", text: "内容 A" },
            b1: { oid: "sha-b", text: null },
            b2: null,
          },
        },
      }),
    );
    const service = createGithubService({ ...baseOptions, fetchImpl });

    const result = await service.getBlobTexts(["sha-a", "sha-b", "sha-c"]);

    expect(result.get("sha-a")).toBe("内容 A");
    expect(result.get("sha-b")).toBeNull();
    expect(result.get("sha-c")).toBeNull();
    expect(calls).toHaveLength(1);
    expect(calls[0].url).toBe("https://api.github.com/graphql");
    expect(calls[0].method).toBe("POST");
    expect(calls[0].headers.Authorization).toBe("Bearer github_pat_test");
    expect(calls[0].headers["Content-Type"]).toBe("application/json");
    expect(calls[0].body).toMatchObject({
      variables: { owner: "AbelTomato", name: "AbelTomato.github.io" },
    });
    expect((calls[0].body as { query: string }).query).toContain(
      'b0: object(oid: "sha-a")',
    );
    expect((calls[0].body as { query: string }).query).toContain(
      'b1: object(oid: "sha-b")',
    );
  });

  it("deduplicates shas, skips requests for empty input and chunks large batches", async () => {
    const shas = Array.from({ length: 51 }, (_, index) => `sha-${index}`);
    const { fetchImpl, calls } = createMockFetch(() =>
      jsonResponse({ data: { repository: {} } }),
    );
    const service = createGithubService({ ...baseOptions, fetchImpl });

    const empty = await service.getBlobTexts([]);
    expect(empty.size).toBe(0);
    expect(calls).toHaveLength(0);

    const result = await service.getBlobTexts([...shas, "sha-0", "sha-0"]);
    expect(calls).toHaveLength(2);
    expect(calls.every((call) => call.path === "/graphql")).toBe(true);
    expect(result.size).toBe(51);
    expect(result.get("sha-50")).toBeNull();
    const firstQuery = (calls[0].body as { query: string }).query;
    const aliasCount = (firstQuery.match(/object\(oid:/g) ?? []).length;
    expect(aliasCount).toBe(50);
  });

  it("maps GraphQL errors and rejects malformed repo config", async () => {
    const rateLimited = createGithubService({
      ...baseOptions,
      fetchImpl: createMockFetch(() =>
        jsonResponse({
          data: null,
          errors: [{ type: "RATE_LIMITED", message: "rate limit" }],
        }),
      ).fetchImpl,
    });
    await expectGithubError(rateLimited.getBlobTexts(["sha-a"]), {
      kind: "rate_limited",
      operation: "getBlobTexts",
    });

    const forbidden = createGithubService({
      ...baseOptions,
      fetchImpl: createMockFetch(() =>
        jsonResponse({
          data: null,
          errors: [{ type: "FORBIDDEN", message: "forbidden" }],
        }),
      ).fetchImpl,
    });
    await expectGithubError(forbidden.getBlobTexts(["sha-a"]), {
      kind: "forbidden",
      operation: "getBlobTexts",
    });

    const invalidRepo = createGithubService({
      token: "github_pat_test",
      repo: "invalid-repo-name",
      fetchImpl: createMockFetch(() => jsonResponse({})).fetchImpl,
    });
    await expectGithubError(invalidRepo.getBlobTexts(["sha-a"]), {
      kind: "validation_failed",
      operation: "getBlobTexts",
    });
  });
});

describe("githubService commitChanges", () => {
  it("creates blobs, tree, commit and updates the branch ref atomically", async () => {
    let blobIndex = 0;
    const { fetchImpl, calls } = createMockFetch((call) => {
      if (call.method === "POST" && call.path === `/repos/${repo}/git/blobs`) {
        blobIndex += 1;
        return jsonResponse({ sha: `blob-${blobIndex}` });
      }
      if (call.method === "GET" && call.path === `/repos/${repo}/git/ref/heads/main`) {
        return jsonResponse({ ref: "refs/heads/main", object: { sha: "head-1" } });
      }
      if (call.method === "GET" && call.path === `/repos/${repo}/git/commits/head-1`) {
        return jsonResponse({ sha: "head-1", tree: { sha: "base-tree" } });
      }
      if (call.method === "POST" && call.path === `/repos/${repo}/git/trees`) {
        return jsonResponse({ sha: "tree-new" });
      }
      if (call.method === "POST" && call.path === `/repos/${repo}/git/commits`) {
        return jsonResponse({ sha: "commit-new" });
      }
      if (call.method === "PATCH" && call.path === `/repos/${repo}/git/refs/heads/main`) {
        return jsonResponse({ ref: "refs/heads/main", object: { sha: "commit-new" } });
      }
      throw new Error(`Unexpected request ${call.method} ${call.path}`);
    });
    const service = createGithubService({ ...baseOptions, fetchImpl });
    const markdown = "---\ntitle: 新文章\n---\n\n正文\n";
    const image = new Uint8Array([0, 1, 2, 255]);

    await expect(
      service.commitChanges({
        message: "docs(blog): add demo",
        changes: [
          {
            path: "src/content/blog/2026/demo/index.md",
            content: markdown,
          },
          {
            path: "src/content/blog/2026/demo/hero.png",
            content: image,
          },
        ],
      }),
    ).resolves.toEqual({
      commitSha: "commit-new",
      treeSha: "tree-new",
      files: [
        { path: "src/content/blog/2026/demo/index.md", blobSha: "blob-1" },
        { path: "src/content/blog/2026/demo/hero.png", blobSha: "blob-2" },
      ],
    });

    const blobCalls = calls.filter((call) => call.path.endsWith("/git/blobs"));
    expect(blobCalls).toHaveLength(2);
    const textBlobBody = blobCalls[0].body as {
      content: string;
      encoding: string;
    };
    expect(textBlobBody).toEqual({
      content: textBase64(markdown),
      encoding: "base64",
    });
    expect(Buffer.from(textBlobBody.content, "base64").toString("utf-8")).toBe(
      markdown,
    );
    expect(blobCalls[0].headers["Content-Type"]).toBe("application/json");
    expect(blobCalls[1].body).toEqual({
      content: Buffer.from(image).toString("base64"),
      encoding: "base64",
    });

    const treeCall = calls.find((call) => call.path === `/repos/${repo}/git/trees`);
    expect(treeCall!.body).toEqual({
      base_tree: "base-tree",
      tree: [
        {
          path: "src/content/blog/2026/demo/index.md",
          mode: "100644",
          type: "blob",
          sha: "blob-1",
        },
        {
          path: "src/content/blog/2026/demo/hero.png",
          mode: "100644",
          type: "blob",
          sha: "blob-2",
        },
      ],
    });

    const commitCall = calls.find(
      (call) => call.method === "POST" && call.path === `/repos/${repo}/git/commits`,
    );
    expect(commitCall!.body).toEqual({
      message: "docs(blog): add demo",
      tree: "tree-new",
      parents: ["head-1"],
    });

    const refUpdateCall = calls.find((call) => call.method === "PATCH");
    expect(refUpdateCall!.body).toEqual({ sha: "commit-new", force: false });
    expect(refUpdateCall!.headers.Authorization).toBe("Bearer github_pat_test");
  });

  it("retries on 422/409 ref conflicts using the latest head", async () => {
    let patchAttempts = 0;
    let refReads = 0;
    let treeCreates = 0;
    let commitCreates = 0;
    const { fetchImpl, calls } = createMockFetch((call) => {
      if (call.method === "POST" && call.path === `/repos/${repo}/git/blobs`) {
        return jsonResponse({ sha: "blob-1" });
      }
      if (call.method === "GET" && call.path === `/repos/${repo}/git/ref/heads/main`) {
        refReads += 1;
        return jsonResponse({ object: { sha: `head-${refReads}` } });
      }
      if (call.method === "GET" && call.path.startsWith(`/repos/${repo}/git/commits/head-`)) {
        const head = call.path.split("/").pop();
        return jsonResponse({ sha: head, tree: { sha: `base-tree-${head}` } });
      }
      if (call.method === "POST" && call.path === `/repos/${repo}/git/trees`) {
        treeCreates += 1;
        return jsonResponse({ sha: `tree-${treeCreates}` });
      }
      if (call.method === "POST" && call.path === `/repos/${repo}/git/commits`) {
        commitCreates += 1;
        return jsonResponse({ sha: `commit-${commitCreates}` });
      }
      if (call.method === "PATCH" && call.path === `/repos/${repo}/git/refs/heads/main`) {
        patchAttempts += 1;
        if (patchAttempts === 1) {
          return jsonResponse({ message: "not fast-forward" }, 422);
        }
        if (patchAttempts === 2) {
          return jsonResponse({ message: "conflict" }, 409);
        }
        return jsonResponse({ object: { sha: "commit-3" } });
      }
      throw new Error(`Unexpected request ${call.method} ${call.path}`);
    });
    const service = createGithubService({ ...baseOptions, fetchImpl });

    await expect(
      service.commitChanges({
        message: "docs(blog): update demo",
        changes: [{ path: "src/content/blog/2026/demo/index.md", content: "v2" }],
      }),
    ).resolves.toEqual({
      commitSha: "commit-3",
      treeSha: "tree-3",
      files: [{ path: "src/content/blog/2026/demo/index.md", blobSha: "blob-1" }],
    });

    expect(refReads).toBe(3);
    expect(calls.filter((call) => call.path.endsWith("/git/blobs"))).toHaveLength(1);

    const treeBodies = calls
      .filter((call) => call.path === `/repos/${repo}/git/trees`)
      .map((call) => (call.body as { base_tree: string }).base_tree);
    expect(treeBodies).toEqual([
      "base-tree-head-1",
      "base-tree-head-2",
      "base-tree-head-3",
    ]);

    const commitBodies = calls
      .filter(
        (call) =>
          call.method === "POST" && call.path === `/repos/${repo}/git/commits`,
      )
      .map((call) => (call.body as { parents: string[] }).parents);
    expect(commitBodies).toEqual([["head-1"], ["head-2"], ["head-3"]]);

    const patchBodies = calls
      .filter((call) => call.method === "PATCH")
      .map((call) => call.body);
    expect(patchBodies).toEqual([
      { sha: "commit-1", force: false },
      { sha: "commit-2", force: false },
      { sha: "commit-3", force: false },
    ]);
  });

  it("gives up with a conflict error after exhausting retries", async () => {
    let patchAttempts = 0;
    const { fetchImpl, calls } = createMockFetch((call) => {
      if (call.method === "POST" && call.path.endsWith("/git/blobs")) {
        return jsonResponse({ sha: "blob-1" });
      }
      if (call.method === "GET" && call.path.includes("/git/ref/heads/main")) {
        return jsonResponse({ object: { sha: "head-1" } });
      }
      if (call.method === "GET" && call.path.includes("/git/commits/head-1")) {
        return jsonResponse({ tree: { sha: "base-tree" } });
      }
      if (call.method === "POST" && call.path.endsWith("/git/trees")) {
        return jsonResponse({ sha: "tree-1" });
      }
      if (call.method === "POST" && call.path.endsWith("/git/commits")) {
        return jsonResponse({ sha: "commit-1" });
      }
      if (call.method === "PATCH") {
        patchAttempts += 1;
        return jsonResponse({ message: "not fast-forward" }, 422);
      }
      throw new Error(`Unexpected request ${call.method} ${call.path}`);
    });
    const service = createGithubService({ ...baseOptions, fetchImpl });

    const error = await expectGithubError(
      service.commitChanges({
        message: "docs(blog): update demo",
        changes: [{ path: "src/content/blog/2026/demo/index.md", content: "v2" }],
      }),
      { kind: "conflict", operation: "updateRef", status: 422 },
    );

    expect(error.message).toContain("请稍后重试");
    expect(patchAttempts).toBe(4);
    expect(calls.filter((call) => call.path.endsWith("/git/blobs"))).toHaveLength(1);
  });

  it("does not retry non-conflict ref update errors", async () => {
    let patchAttempts = 0;
    const { fetchImpl } = createMockFetch((call) => {
      if (call.method === "POST" && call.path.endsWith("/git/blobs")) {
        return jsonResponse({ sha: "blob-1" });
      }
      if (call.method === "GET" && call.path.includes("/git/ref/")) {
        return jsonResponse({ object: { sha: "head-1" } });
      }
      if (call.method === "GET" && call.path.includes("/git/commits/")) {
        return jsonResponse({ tree: { sha: "base-tree" } });
      }
      if (call.method === "POST" && call.path.endsWith("/git/trees")) {
        return jsonResponse({ sha: "tree-1" });
      }
      if (call.method === "POST" && call.path.endsWith("/git/commits")) {
        return jsonResponse({ sha: "commit-1" });
      }
      if (call.method === "PATCH") {
        patchAttempts += 1;
        return jsonResponse({ message: "Bad credentials" }, 401);
      }
      throw new Error(`Unexpected request ${call.method} ${call.path}`);
    });
    const service = createGithubService({ ...baseOptions, fetchImpl });

    await expectGithubError(
      service.commitChanges({
        message: "docs(blog): update demo",
        changes: [{ path: "src/content/blog/2026/demo/index.md", content: "v2" }],
      }),
      { kind: "unauthorized", operation: "updateRef", status: 401 },
    );
    expect(patchAttempts).toBe(1);
  });

  it("honors a custom maxRetries limit", async () => {
    let patchAttempts = 0;
    const { fetchImpl } = createMockFetch((call) => {
      if (call.method === "POST" && call.path.endsWith("/git/blobs")) {
        return jsonResponse({ sha: "blob-1" });
      }
      if (call.method === "GET" && call.path.includes("/git/ref/")) {
        return jsonResponse({ object: { sha: "head-1" } });
      }
      if (call.method === "GET" && call.path.includes("/git/commits/")) {
        return jsonResponse({ tree: { sha: "base-tree" } });
      }
      if (call.method === "POST" && call.path.endsWith("/git/trees")) {
        return jsonResponse({ sha: "tree-1" });
      }
      if (call.method === "POST" && call.path.endsWith("/git/commits")) {
        return jsonResponse({ sha: "commit-1" });
      }
      if (call.method === "PATCH") {
        patchAttempts += 1;
        return jsonResponse({}, 409);
      }
      throw new Error(`Unexpected request ${call.method} ${call.path}`);
    });
    const service = createGithubService({
      ...baseOptions,
      fetchImpl,
      maxRetries: 1,
    });

    await expectGithubError(
      service.commitChanges({
        message: "docs(blog): update demo",
        changes: [{ path: "src/content/blog/2026/demo/index.md", content: "v2" }],
      }),
      { kind: "conflict", operation: "updateRef", status: 409 },
    );
    expect(patchAttempts).toBe(2);
  });

  it("checks expectedShas before creating any git objects", async () => {
    const currentSha = "current-sha";
    const { fetchImpl, calls } = createMockFetch((call) => {
      if (call.method === "GET" && call.path.includes("/git/ref/")) {
        return jsonResponse({ object: { sha: "head-1" } });
      }
      if (call.method === "GET" && call.path.includes("/git/commits/head-1")) {
        return jsonResponse({ tree: { sha: "base-tree" } });
      }
      if (call.method === "GET" && call.path.includes("/contents/")) {
        return jsonResponse({
          type: "file",
          sha: currentSha,
          size: 10,
          encoding: "base64",
          content: textBase64("old"),
        });
      }
      throw new Error(`Unexpected request ${call.method} ${call.path}`);
    });
    const service = createGithubService({ ...baseOptions, fetchImpl });

    await expectGithubError(
      service.commitChanges({
        message: "docs(blog): update demo",
        changes: [{ path: "src/content/blog/2026/demo/index.md", content: "new" }],
        expectedShas: {
          "src/content/blog/2026/demo/index.md": "stale-sha",
        },
      }),
      { kind: "conflict", operation: "commitChanges" },
    );

    expect(calls).toHaveLength(3);
    expect(
      calls.some((call) =>
        call.path.endsWith("/git/blobs") ||
        call.path.endsWith("/git/trees") ||
        call.path.endsWith("/git/commits") && call.method === "POST" ||
        call.method === "PATCH",
      ),
    ).toBe(false);
  });

  it("accepts matching expectedShas and new-file expectations", async () => {
    const { fetchImpl, calls } = createMockFetch((call) => {
      if (call.method === "GET" && call.path.includes("/git/ref/")) {
        return jsonResponse({ object: { sha: "head-1" } });
      }
      if (call.method === "GET" && call.path.includes("/git/commits/head-1")) {
        return jsonResponse({ tree: { sha: "base-tree" } });
      }
      if (call.method === "GET" && call.path.includes("/contents/")) {
        if (call.path.includes("index.md")) {
          return jsonResponse({
            type: "file",
            sha: "existing-sha",
            size: 3,
            encoding: "base64",
            content: textBase64("old"),
          });
        }
        return jsonResponse({ message: "Not Found" }, 404);
      }
      if (call.method === "POST" && call.path.endsWith("/git/blobs")) {
        return jsonResponse({ sha: "blob-1" });
      }
      if (call.method === "POST" && call.path.endsWith("/git/trees")) {
        return jsonResponse({ sha: "tree-1" });
      }
      if (call.method === "POST" && call.path.endsWith("/git/commits")) {
        return jsonResponse({ sha: "commit-1" });
      }
      if (call.method === "PATCH") {
        return jsonResponse({ object: { sha: "commit-1" } });
      }
      throw new Error(`Unexpected request ${call.method} ${call.path}`);
    });
    const service = createGithubService({ ...baseOptions, fetchImpl });

    await expect(
      service.commitChanges({
        message: "docs(blog): update demo",
        changes: [
          { path: "src/content/blog/2026/demo/index.md", content: "new" },
          { path: "src/content/blog/2026/demo/new.png", content: "img" },
        ],
        expectedShas: {
          "src/content/blog/2026/demo/index.md": "existing-sha",
          "src/content/blog/2026/demo/new.png": null,
        },
      }),
    ).resolves.toMatchObject({ commitSha: "commit-1" });

    expect(calls.filter((call) => call.method === "PATCH")).toHaveLength(1);
  });

  it("rejects missing files when expected to exist", async () => {
    const { fetchImpl } = createMockFetch((call) => {
      if (call.method === "GET" && call.path.includes("/git/ref/")) {
        return jsonResponse({ object: { sha: "head-1" } });
      }
      if (call.method === "GET" && call.path.includes("/git/commits/head-1")) {
        return jsonResponse({ tree: { sha: "base-tree" } });
      }
      if (call.method === "GET" && call.path.includes("/contents/")) {
        return jsonResponse({ message: "Not Found" }, 404);
      }
      throw new Error(`Unexpected request ${call.method} ${call.path}`);
    });
    const service = createGithubService({ ...baseOptions, fetchImpl });

    const error = await expectGithubError(
      service.commitChanges({
        message: "docs(blog): update demo",
        changes: [{ path: "src/content/blog/2026/demo/index.md", content: "x" }],
        expectedShas: { "src/content/blog/2026/demo/index.md": "expected-sha" },
      }),
      { kind: "conflict", operation: "commitChanges" },
    );
    expect(error.message).toContain("刷新");
  });

  it("rejects empty messages, empty changes and unsafe paths", async () => {
    const { fetchImpl, calls } = createMockFetch(() => jsonResponse({}));
    const service = createGithubService({ ...baseOptions, fetchImpl });

    await expectGithubError(
      service.commitChanges({ message: "  ", changes: [] }),
      { kind: "validation_failed", operation: "commitChanges" },
    );
    await expectGithubError(
      service.commitChanges({ message: "docs: x", changes: [] }),
      { kind: "validation_failed", operation: "commitChanges" },
    );
    await expectGithubError(
      service.commitChanges({
        message: "docs: x",
        changes: [{ path: "../outside.md", content: "x" }],
      }),
      { kind: "validation_failed", operation: "commitChanges" },
    );
    await expectGithubError(
      service.commitChanges({
        message: "docs: x",
        changes: [
          { path: "src/content/blog/a//index.md", content: "x" },
          { path: "/src/content/blog/index.md", content: "x" },
          { path: "src\\content\\blog\\index.md", content: "x" },
          { path: "./index.md", content: "x" },
          { path: "src/content/blog/a/../b.md", content: "x" },
        ],
      }),
      { kind: "validation_failed", operation: "commitChanges" },
    );
    await expectGithubError(
      service.commitChanges({
        message: "docs: x",
        changes: [
          { path: "src/content/blog/a/index.md", content: "x" },
          { path: "src/content/blog/a/index.md", content: "y" },
        ],
      }),
      { kind: "validation_failed", operation: "commitChanges" },
    );
    expect(calls).toHaveLength(0);
  });
});

describe("githubService error mapping", () => {
  it("maps 401 to unauthorized", async () => {
    const { fetchImpl } = createMockFetch(() =>
      jsonResponse({ message: "Bad credentials" }, 401),
    );
    const service = createGithubService({ ...baseOptions, fetchImpl });

    const error = await expectGithubError(service.getTree(), {
      kind: "unauthorized",
      status: 401,
      operation: "getTree",
    });
    expect(error.message).toContain("GITHUB_TOKEN");
  });

  it("maps 403 to forbidden and rate limit exhaustion to rate_limited", async () => {
    const forbiddenFetch = createMockFetch(() =>
      jsonResponse({ message: "Resource not accessible" }, 403),
    );
    const forbiddenService = createGithubService({
      ...baseOptions,
      fetchImpl: forbiddenFetch.fetchImpl,
    });
    await expectGithubError(forbiddenService.getTree(), {
      kind: "forbidden",
      status: 403,
    });

    const rateLimitFetch = createMockFetch(() =>
      jsonResponse(
        { message: "API rate limit exceeded" },
        403,
        { "x-ratelimit-remaining": "0" },
      ),
    );
    const rateLimitService = createGithubService({
      ...baseOptions,
      fetchImpl: rateLimitFetch.fetchImpl,
    });
    await expectGithubError(rateLimitService.getTree(), {
      kind: "rate_limited",
      status: 403,
    });
  });

  it("maps 429, 404, 500 and network failures", async () => {
    const cases: Array<{
      response: () => Response | Promise<Response>;
      kind: string;
      status?: number;
    }> = [
      {
        response: () => jsonResponse({ message: "slow down" }, 429),
        kind: "rate_limited",
        status: 429,
      },
      {
        response: () => jsonResponse({ message: "Not Found" }, 404),
        kind: "not_found",
        status: 404,
      },
      {
        response: () =>
          jsonResponse({ message: "sensitive-github-body" }, 503),
        kind: "unavailable",
        status: 503,
      },
      {
        response: () => Promise.reject(new TypeError("network down")),
        kind: "unavailable",
      },
      {
        response: () =>
          new Response("<html>not json</html>", {
            status: 200,
            headers: { "content-type": "text/html" },
          }),
        kind: "unavailable",
        status: 200,
      },
    ];

    for (const testCase of cases) {
      const { fetchImpl } = createMockFetch(testCase.response);
      const service = createGithubService({ ...baseOptions, fetchImpl });
      const error = await expectGithubError(service.getTree(), {
        kind: testCase.kind,
        status: testCase.status,
        operation: "getTree",
      });
      expect(error.message).not.toContain("sensitive-github-body");
    }
  });

  it("maps 422 on git object creation to validation_failed", async () => {
    const { fetchImpl } = createMockFetch((call) => {
      if (call.method === "GET" && call.path.includes("/git/ref/")) {
        return jsonResponse({ object: { sha: "head-1" } });
      }
      if (call.method === "GET" && call.path.includes("/git/commits/")) {
        return jsonResponse({ tree: { sha: "base-tree" } });
      }
      if (call.method === "POST" && call.path.endsWith("/git/blobs")) {
        return jsonResponse({ sha: "blob-1" });
      }
      if (call.method === "POST" && call.path.endsWith("/git/trees")) {
        return jsonResponse({ message: "Invalid tree" }, 422);
      }
      throw new Error(`Unexpected request ${call.method} ${call.path}`);
    });
    const service = createGithubService({ ...baseOptions, fetchImpl });

    await expectGithubError(
      service.commitChanges({
        message: "docs(blog): add demo",
        changes: [{ path: "src/content/blog/2026/demo/index.md", content: "x" }],
      }),
      { kind: "validation_failed", status: 422, operation: "createTree" },
    );
  });

  it("requires token, repo and branch", () => {
    expect(() =>
      createGithubService({ token: " ", repo, branch: "main" }),
    ).toThrow();
    expect(() =>
      createGithubService({ token: "t", repo: "", branch: "main" }),
    ).toThrow();
    expect(() =>
      createGithubService({ token: "t", repo, branch: " " }),
    ).toThrow();
  });

  it("uses the default fetch implementation when none is injected", async () => {
    const fetchSpy = vi.fn().mockResolvedValue(jsonResponse({ tree: [] }));
    vi.stubGlobal("fetch", fetchSpy);
    try {
      const service = createGithubService(baseOptions);
      await expect(service.getTree()).resolves.toEqual([]);
      expect(fetchSpy).toHaveBeenCalledWith(
        `${repoApi}/git/trees/main?recursive=1`,
        expect.objectContaining({ method: "GET" }),
      );
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
