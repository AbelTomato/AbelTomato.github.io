import { describe, expect, it, vi } from "vitest";

import { HttpError } from "../http/errors";
import {
  ContentValidationError,
  parsePostSource,
} from "../validation/contentSchemas";
import {
  createContentService,
  parseColumnDefinitions,
} from "./contentService";
import {
  GithubError,
  type CommitChangesInput,
  type GithubFileChange,
  type GithubService,
  type GithubTreeEntry,
} from "./githubService";

const CONTENT_BASE = "src/content/blog";
const COLUMNS_PATH = "src/features/columns/data/columns.ts";
const NOW = Date.UTC(2026, 11, 28, 2, 0, 0);

const COLUMNS_SOURCE = `import type { ColumnDefinition } from "../types";

export const columnDefinitions: ColumnDefinition[] = [
  {
    slug: "max-flow",
    title: "最大流算法",
    description: "从一道dp开始的机缘巧合",
    order: 1,
  },
  {
    slug: "essays",
    title: "随笔",
    description: "拥抱幸福，正视痛苦",
    order: 2,
  },
];
`;

function postSource(frontmatter: string, body = "正文内容") {
  return `---\n${frontmatter}\n---\n\n${body}\n`;
}

const SAMPLE_POST = postSource(
  [
    "title: '示例文章'",
    "description: '示例摘要'",
    'pubDate: "2026-12-27T10:00:00+08:00"',
    'tags: ["astro", "测试"]',
    "draft: true",
  ].join("\n"),
  "正文内容 ![图](./hero.png)",
);

const SAMPLE_POST_2 = postSource(
  [
    "title: '旧文章'",
    "description: '旧摘要'",
    'pubDate: "2025-01-01"',
    "column:",
    "  slug: essays",
    "  order: 1",
  ].join("\n"),
  "旧正文",
);

interface FakeFile {
  content: string | Uint8Array;
  sha: string;
}

function createFakeGithub(initial: Record<string, string | Uint8Array>) {
  const files = new Map<string, FakeFile>();
  let counter = 0;
  for (const [path, content] of Object.entries(initial)) {
    counter += 1;
    files.set(path, { content, sha: `sha-${counter}` });
  }

  const commits: CommitChangesInput[] = [];

  const github: GithubService = {
    async getTree(): Promise<GithubTreeEntry[]> {
      return [...files.entries()].map(([path, file]) => ({
        path,
        type: "blob" as const,
        sha: file.sha,
      }));
    },
    async getFile(path) {
      const file = files.get(path);
      if (!file) {
        return null;
      }
      const text =
        typeof file.content === "string"
          ? file.content
          : new TextDecoder().decode(file.content);
      return {
        path,
        sha: file.sha,
        size:
          typeof file.content === "string"
            ? new TextEncoder().encode(file.content).byteLength
            : file.content.byteLength,
        text,
      };
    },
    async getBlobTexts(shas) {
      const wanted = new Set(shas);
      const result = new Map<string, string | null>();
      for (const file of files.values()) {
        if (!wanted.has(file.sha)) {
          continue;
        }
        result.set(
          file.sha,
          typeof file.content === "string"
            ? file.content
            : new TextDecoder().decode(file.content),
        );
      }
      return result;
    },
    async commitChanges(input) {
      commits.push(input);
      for (const [path, expected] of Object.entries(input.expectedShas ?? {})) {
        const actual = files.get(path)?.sha ?? null;
        if (actual !== expected) {
          throw new GithubError(
            "conflict",
            expected === null
              ? "目标文件已存在，请刷新后重试"
              : "文件已被其他提交修改，请刷新后重试",
            { operation: "commitChanges" },
          );
        }
      }
      const resultFiles = input.changes.map((change: GithubFileChange) => {
        counter += 1;
        const sha = `sha-${counter}`;
        files.set(change.path, { content: change.content, sha });
        return { path: change.path, blobSha: sha };
      });
      return {
        commitSha: `commit-${commits.length}`,
        treeSha: `tree-${commits.length}`,
        files: resultFiles,
      };
    },
  };

  return { github, files, commits };
}

function createService(
  initial: Record<string, string | Uint8Array>,
  options: { now?: () => number; contentBase?: string } = {},
) {
  const fake = createFakeGithub(initial);
  const service = createContentService({
    github: fake.github,
    contentBase: options.contentBase ?? CONTENT_BASE,
    repo: "AbelTomato/AbelTomato.github.io",
    branch: "main",
    columnsPath: COLUMNS_PATH,
    now: options.now ?? (() => NOW),
  });
  return { ...fake, service };
}

const BASE_FILES: Record<string, string | Uint8Array> = {
  [COLUMNS_PATH]: COLUMNS_SOURCE,
  [`${CONTENT_BASE}/2026/demo/index.md`]: SAMPLE_POST,
  [`${CONTENT_BASE}/2026/demo/hero.png`]: new Uint8Array([137, 80, 78, 71]),
  [`${CONTENT_BASE}/2025/old/index.md`]: SAMPLE_POST_2,
  [`${CONTENT_BASE}/2025/old/notes.txt`]: "not an image",
  [`${CONTENT_BASE}/2025/old/cover.webp`]: new Uint8Array([1, 2, 3]),
  "README.md": "readme",
};

describe("parseColumnDefinitions", () => {
  it("parses column definitions in order", () => {
    expect(parseColumnDefinitions(COLUMNS_SOURCE)).toEqual([
      {
        slug: "max-flow",
        title: "最大流算法",
        description: "从一道dp开始的机缘巧合",
        order: 1,
      },
      {
        slug: "essays",
        title: "随笔",
        description: "拥抱幸福，正视痛苦",
        order: 2,
      },
    ]);
  });

  it("rejects missing or malformed definitions", () => {
    expect(() => parseColumnDefinitions("export const other = [];")).toThrow(
      "未找到 columnDefinitions 数组",
    );
    expect(() =>
      parseColumnDefinitions("export const columnDefinitions = [];"),
    ).toThrow("columnDefinitions 为空或格式无法解析");
    expect(() =>
      parseColumnDefinitions(
        'export const columnDefinitions = [{ slug: "a", title: "A" }];',
      ),
    ).toThrow("专栏定义缺少 slug/title/order 字段");
    expect(() =>
      parseColumnDefinitions(
        'export const columnDefinitions = [{ slug: "a", title: "A", order: 1 }, { slug: "a", title: "B", order: 2 }];',
      ),
    ).toThrow("专栏 slug 重复：a");
  });
});

describe("contentService meta", () => {
  it("returns years from posts plus current year and parsed columns", async () => {
    const { service } = createService(BASE_FILES);

    await expect(service.getMeta()).resolves.toEqual({
      years: ["2026", "2025"],
      columns: [
        { slug: "max-flow", title: "最大流算法", description: "从一道dp开始的机缘巧合", order: 1 },
        { slug: "essays", title: "随笔", description: "拥抱幸福，正视痛苦", order: 2 },
      ],
    });
  });

  it("includes the current Shanghai year for empty repositories", async () => {
    const { service } = createService({ [COLUMNS_PATH]: COLUMNS_SOURCE });

    await expect(service.getMeta()).resolves.toMatchObject({
      years: ["2026"],
    });
  });

  it("falls back to empty columns when columns.ts is missing or unparsable", async () => {
    const consoleErrorSpy = vi
      .spyOn(console, "error")
      .mockImplementation(() => {});

    const missing = createService({ [`${CONTENT_BASE}/2026/demo/index.md`]: SAMPLE_POST });
    await expect(missing.service.getMeta()).resolves.toMatchObject({ columns: [] });

    const broken = createService({ [COLUMNS_PATH]: "export const columnDefinitions = [oops" });
    await expect(broken.service.getMeta()).resolves.toMatchObject({ columns: [] });

    expect(consoleErrorSpy).toHaveBeenCalled();
    consoleErrorSpy.mockRestore();
  });
});

describe("contentService posts", () => {
  it("lists posts sorted by pubDate desc with metadata", async () => {
    const { service } = createService(BASE_FILES);

    const posts = await service.listPosts();

    expect(posts).toEqual([
      {
        path: `${CONTENT_BASE}/2026/demo/index.md`,
        year: "2026",
        slug: "demo",
        title: "示例文章",
        description: "示例摘要",
        pubDate: "2026-12-27T10:00:00+08:00",
        tags: ["astro", "测试"],
        draft: true,
        format: "md",
      },
      {
        path: `${CONTENT_BASE}/2025/old/index.md`,
        year: "2025",
        slug: "old",
        title: "旧文章",
        description: "旧摘要",
        pubDate: "2025-01-01",
        tags: [],
        draft: false,
        format: "md",
        column: { slug: "essays", order: 1 },
      },
    ]);
  });

  it("keeps unparsable posts in the list with a parseError", async () => {
    const consoleErrorSpy = vi
      .spyOn(console, "error")
      .mockImplementation(() => {});
    const { service } = createService({
      ...BASE_FILES,
      [`${CONTENT_BASE}/2026/broken/index.mdx`]: "no frontmatter here",
    });

    const posts = await service.listPosts();
    const broken = posts.find((post) => post.slug === "broken");

    expect(broken).toMatchObject({
      path: `${CONTENT_BASE}/2026/broken/index.mdx`,
      format: "mdx",
      title: "broken",
      draft: true,
      parseError: "文章缺少 frontmatter，文件需以 --- 开头",
    });
    consoleErrorSpy.mockRestore();
  });

  it("returns post detail with sha, frontmatter, body and images", async () => {
    const { service } = createService(BASE_FILES);

    const detail = await service.getPost(`${CONTENT_BASE}/2026/demo/index.md`);

    expect(detail.path).toBe(`${CONTENT_BASE}/2026/demo/index.md`);
    expect(detail.sha).toBe("sha-2");
    expect(detail.frontmatter).toMatchObject({
      title: "示例文章",
      description: "示例摘要",
      tags: ["astro", "测试"],
      draft: true,
      author: "AbelTomato",
      comments: true,
    });
    expect(detail.body).toBe("正文内容 ![图](./hero.png)");
    expect(detail.frontmatterRaw).toContain("title: '示例文章'");
    expect(detail.images).toEqual([
      {
        filename: "hero.png",
        ref: "./hero.png",
        path: `${CONTENT_BASE}/2026/demo/hero.png`,
        url: "https://raw.githubusercontent.com/AbelTomato/AbelTomato.github.io/main/src/content/blog/2026/demo/hero.png",
      },
    ]);
  });

  it("supports mdx detail with encoded image urls", async () => {
    const { service } = createService({
      ...BASE_FILES,
      [`${CONTENT_BASE}/2026/中文/封面 图.png`]: new Uint8Array([1]),
      [`${CONTENT_BASE}/2026/中文/index.mdx`]: SAMPLE_POST,
    });

    const detail = await service.getPost(`${CONTENT_BASE}/2026/中文/index.mdx`);

    expect(detail.format).toBe("mdx");
    expect(detail.slug).toBe("中文");
    expect(detail.images).toEqual([
      {
        filename: "封面 图.png",
        ref: "./封面 图.png",
        path: `${CONTENT_BASE}/2026/中文/封面 图.png`,
        url: `https://raw.githubusercontent.com/AbelTomato/AbelTomato.github.io/main/${CONTENT_BASE}/2026/${encodeURIComponent("中文")}/${encodeURIComponent("封面 图.png")}`,
      },
    ]);
  });

  it("throws 404 for missing posts and rejects unsafe paths", async () => {
    const { service } = createService(BASE_FILES);

    await expect(
      service.getPost(`${CONTENT_BASE}/2026/missing/index.md`),
    ).rejects.toMatchObject({ status: 404, code: "NOT_FOUND" });

    for (const badPath of [
      `${CONTENT_BASE}/2026/../2026/demo/index.md`,
      "/etc/passwd",
      `${CONTENT_BASE}/2026/demo/hero.png`,
      "README.md",
    ]) {
      await expect(service.getPost(badPath)).rejects.toBeInstanceOf(
        ContentValidationError,
      );
    }
  });
});

describe("contentService savePost", () => {
  it("creates a new draft post and returns the committed sha", async () => {
    const { service, files, commits } = createService(BASE_FILES);

    const result = await service.savePost({
      slug: "new-post",
      year: "2026",
      frontmatter: {
        title: "新文章",
        description: "新摘要",
        pubDate: "2026-12-28T09:00:00+08:00",
        tags: ["astro"],
        draft: true,
      },
      body: "新正文",
    });

    const targetPath = `${CONTENT_BASE}/2026/new-post/index.md`;
    expect(result).toMatchObject({
      path: targetPath,
      year: "2026",
      slug: "new-post",
      format: "md",
      commitSha: "commit-1",
    });
    expect(result.sha).toBe(files.get(targetPath)?.sha);

    expect(commits).toHaveLength(1);
    expect(commits[0]).toMatchObject({
      message: "docs(blog): add new-post",
      expectedShas: { [targetPath]: null },
    });

    const saved = files.get(targetPath)?.content;
    expect(typeof saved).toBe("string");
    const parsed = parsePostSource(saved as string);
    expect(parsed.frontmatter).toMatchObject({
      title: "新文章",
      description: "新摘要",
      tags: ["astro"],
      draft: true,
    });
    expect(parsed.body).toBe("新正文");
  });

  it("returns conflict when the new post already exists without committing", async () => {
    const { service, commits } = createService(BASE_FILES);

    await expect(
      service.savePost({
        slug: "demo",
        year: "2026",
        frontmatter: {
          title: "重复",
          description: "摘要",
          pubDate: "2026-12-28",
        },
        body: "正文",
      }),
    ).rejects.toMatchObject({
      status: 409,
      code: "CONFLICT",
      message: "同目录下已存在同名文章，请更换 slug 或直接编辑现有文章",
    });
    expect(commits).toHaveLength(0);
  });

  it("allows creating a post when its directory only contains uploaded assets", async () => {
    const { service, commits } = createService({
      ...BASE_FILES,
      [`${CONTENT_BASE}/2026/with-assets/abc123-cover.png`]: new Uint8Array([1, 2, 3]),
    });

    const result = await service.savePost({
      slug: "with-assets",
      year: "2026",
      frontmatter: {
        title: "先传图后保存",
        description: "摘要",
        pubDate: "2026-12-28",
      },
      body: "正文",
    });

    expect(result.path).toBe(`${CONTENT_BASE}/2026/with-assets/index.md`);
    expect(commits).toHaveLength(1);
  });

  it("updates an existing post with baseSha and writes back to index.mdx", async () => {
    const { service, files, commits } = createService({
      ...BASE_FILES,
      [`${CONTENT_BASE}/2026/mdx-post/index.mdx`]: SAMPLE_POST,
    });

    const detail = await service.getPost(`${CONTENT_BASE}/2026/mdx-post/index.mdx`);
    const result = await service.savePost({
      path: detail.path,
      slug: "mdx-post",
      year: "2026",
      baseSha: detail.sha,
      frontmatter: {
        title: "更新后的标题",
        description: "更新后的摘要",
        pubDate: "2026-12-27T10:00:00+08:00",
        draft: false,
      },
      body: "更新后的正文",
    });

    expect(result).toMatchObject({
      path: `${CONTENT_BASE}/2026/mdx-post/index.mdx`,
      format: "mdx",
    });
    expect(commits[0]?.message).toBe("docs(blog): update mdx-post");
    expect(commits[0]?.expectedShas).toEqual({
      [`${CONTENT_BASE}/2026/mdx-post/index.mdx`]: detail.sha,
    });

    const saved = parsePostSource(files.get(result.path)?.content as string);
    expect(saved.frontmatter).toMatchObject({
      title: "更新后的标题",
      draft: false,
    });
    expect(saved.frontmatter.author).toBe("AbelTomato");

    await expect(
      service.savePost({
        path: detail.path,
        slug: "mdx-post",
        year: "2026",
        baseSha: detail.sha,
        frontmatter: {
          title: "过期保存",
          description: "摘要",
          pubDate: "2026-12-27",
        },
        body: "正文",
      }),
    ).rejects.toMatchObject({ kind: "conflict" });
  });

  it("requires baseSha and matching year/slug when updating", async () => {
    const { service } = createService(BASE_FILES);
    const detail = await service.getPost(`${CONTENT_BASE}/2026/demo/index.md`);
    const frontmatter = {
      title: "示例文章",
      description: "示例摘要",
      pubDate: "2026-12-27T10:00:00+08:00",
    };

    await expect(
      service.savePost({
        path: detail.path,
        slug: "demo",
        year: "2026",
        frontmatter,
        body: "正文",
      }),
    ).rejects.toThrow("缺少 baseSha");

    await expect(
      service.savePost({
        path: detail.path,
        slug: "renamed",
        year: "2026",
        baseSha: detail.sha,
        frontmatter,
        body: "正文",
      }),
    ).rejects.toThrow("暂不支持修改已有文章的年份或 slug");

    await expect(
      service.savePost({
        path: `${CONTENT_BASE}/2026/../evil/index.md`,
        slug: "evil",
        year: "2026",
        baseSha: detail.sha,
        frontmatter,
        body: "正文",
      }),
    ).rejects.toBeInstanceOf(ContentValidationError);
  });

  it("rejects invalid slug, year, frontmatter and body types", async () => {
    const base = {
      slug: "valid-slug",
      year: "2026",
      frontmatter: {
        title: "标题",
        description: "摘要",
        pubDate: "2026-12-28",
      },
      body: "正文",
    };

    await expect(
      createService(BASE_FILES).service.savePost({ ...base, slug: "a/b" }),
    ).rejects.toThrow("slug 包含非法字符");
    await expect(
      createService(BASE_FILES).service.savePost({ ...base, slug: "  " }),
    ).rejects.toThrow("slug 不能为空");
    await expect(
      createService(BASE_FILES).service.savePost({ ...base, year: "26" }),
    ).rejects.toThrow("年份必须是四位数字");
    await expect(
      createService(BASE_FILES).service.savePost({
        ...base,
        frontmatter: { ...base.frontmatter, title: "" },
      }),
    ).rejects.toThrow("标题不能为空");
    await expect(
      createService(BASE_FILES).service.savePost({ ...base, body: 123 }),
    ).rejects.toBeInstanceOf(ContentValidationError);
  });

  it("validates column existence and order conflicts, excluding the post itself", async () => {
    const { service } = createService(BASE_FILES);
    const frontmatter = {
      title: "新文章",
      description: "摘要",
      pubDate: "2026-12-28",
    };

    await expect(
      service.savePost({
        slug: "unknown-column",
        year: "2026",
        frontmatter: { ...frontmatter, column: { slug: "nope", order: 1 } },
        body: "正文",
      }),
    ).rejects.toThrow("专栏不存在：nope");

    await expect(
      service.savePost({
        slug: "order-conflict",
        year: "2026",
        frontmatter: { ...frontmatter, column: { slug: "essays", order: 1 } },
        body: "正文",
      }),
    ).rejects.toThrow("专栏「essays」的顺序 1 已被文章「旧文章」占用");

    const detail = await service.getPost(`${CONTENT_BASE}/2025/old/index.md`);
    await expect(
      service.savePost({
        path: detail.path,
        slug: "old",
        year: "2025",
        baseSha: detail.sha,
        frontmatter: {
          ...frontmatter,
          column: { slug: "essays", order: 1 },
          draft: false,
        },
        body: "旧正文",
      }),
    ).resolves.toMatchObject({ path: detail.path });
  });

  it("validates heroImage and body local image references", async () => {
    const { service } = createService(BASE_FILES);
    const frontmatter = {
      title: "新文章",
      description: "摘要",
      pubDate: "2026-12-28",
    };

    await expect(
      service.savePost({
        slug: "missing-hero",
        year: "2026",
        frontmatter: { ...frontmatter, heroImage: "./missing.png" },
        body: "正文",
      }),
    ).rejects.toThrow("heroImage 引用的文件不存在：./missing.png");

    await expect(
      service.savePost({
        slug: "missing-body-image",
        year: "2026",
        frontmatter,
        body: "![图](./missing.png)",
      }),
    ).rejects.toThrow("正文引用的文件不存在：./missing.png");

    // 已有文章目录中的图片可直接引用
    await expect(
      service.savePost({
        path: `${CONTENT_BASE}/2026/demo/index.md`,
        slug: "demo",
        year: "2026",
        baseSha: "sha-2",
        frontmatter: { ...frontmatter, heroImage: "./hero.png" },
        body: "![图](./hero.png)",
      }),
    ).resolves.toMatchObject({ slug: "demo" });
  });
});

describe("contentService uploadAsset", () => {
  it("commits an asset into the post directory and returns a relative ref", async () => {
    const { service, files, commits } = createService(BASE_FILES);

    const result = await service.uploadAsset({
      path: `${CONTENT_BASE}/2026/new-post/index.md`,
      filename: "我的 图片.png",
      contentType: "image/png",
      dataBase64: Buffer.from([137, 80, 78, 71]).toString("base64"),
    });

    expect(result.ref).toMatch(/^\.\/[a-z0-9]+-我的-图片\.png$/);
    expect(result.filename).toBe(result.ref.slice(2));
    expect(result.path).toBe(`${CONTENT_BASE}/2026/new-post/${result.filename}`);
    expect(result.commitSha).toBe("commit-1");
    expect(commits[0]?.message).toBe("docs(blog): add asset for new-post");
    expect(commits[0]?.expectedShas).toEqual({ [result.path]: null });
    expect(Array.from(files.get(result.path)?.content as Uint8Array)).toEqual([
      137, 80, 78, 71,
    ]);
    expect(result.sha).toBe(files.get(result.path)?.sha);
  });

  it("rejects unsupported image types and unsafe post paths", async () => {
    const { service } = createService(BASE_FILES);

    await expect(
      service.uploadAsset({
        path: `${CONTENT_BASE}/2026/demo/index.md`,
        filename: "evil.svg",
        contentType: "image/svg+xml",
        dataBase64: "aGVsbG8=",
      }),
    ).rejects.toThrow("不支持的图片类型");

    await expect(
      service.uploadAsset({
        path: `${CONTENT_BASE}/../../outside/index.md`,
        filename: "a.png",
        contentType: "image/png",
        dataBase64: "aGVsbG8=",
      }),
    ).rejects.toBeInstanceOf(ContentValidationError);
  });
});

describe("contentService error types", () => {
  it("loads post contents with a single batched blob request", async () => {
    const fake = createFakeGithub(BASE_FILES);
    const getFile = vi.fn(fake.github.getFile);
    const getBlobTexts = vi.fn(fake.github.getBlobTexts);
    const service = createContentService({
      github: { ...fake.github, getFile, getBlobTexts },
      contentBase: CONTENT_BASE,
      repo: "AbelTomato/AbelTomato.github.io",
      branch: "main",
      columnsPath: COLUMNS_PATH,
    });

    const posts = await service.listPosts();

    expect(posts).toHaveLength(2);
    expect(getBlobTexts).toHaveBeenCalledTimes(1);
    expect(getFile).not.toHaveBeenCalled();
  });

  it("propagates GitHub errors from batch blob reads instead of marking parse errors", async () => {
    const fake = createFakeGithub(BASE_FILES);
    const service = createContentService({
      github: {
        ...fake.github,
        getBlobTexts: vi.fn().mockRejectedValue(
          new GithubError("rate_limited", "GitHub API 请求频率超限，请稍后重试", {
            operation: "getBlobTexts",
          }),
        ),
      },
      contentBase: CONTENT_BASE,
      repo: "AbelTomato/AbelTomato.github.io",
      branch: "main",
      columnsPath: COLUMNS_PATH,
    });

    await expect(service.listPosts()).rejects.toMatchObject({
      kind: "rate_limited",
    });
  });

  it("propagates GitHub errors from the client", async () => {
    const github: GithubService = {
      getTree: vi
        .fn()
        .mockRejectedValue(
          new GithubError("unavailable", "GitHub 服务暂时不可用，请稍后重试", {
            operation: "getTree",
          }),
        ),
      getFile: vi.fn(),
      getBlobTexts: vi.fn(),
      commitChanges: vi.fn(),
    };
    const service = createContentService({
      github,
      contentBase: CONTENT_BASE,
      repo: "AbelTomato/AbelTomato.github.io",
      branch: "main",
    });

    await expect(service.listPosts()).rejects.toMatchObject({
      kind: "unavailable",
    });
  });

  it("throws HttpError 404 for missing posts", async () => {
    const { service } = createService(BASE_FILES);

    const error = await service
      .getPost(`${CONTENT_BASE}/2026/missing/index.md`)
      .catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(HttpError);
    expect((error as HttpError).status).toBe(404);
  });
});
