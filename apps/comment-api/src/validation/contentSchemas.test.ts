import { describe, expect, it } from "vitest";

import {
  ASSET_MAX_BYTES,
  ContentValidationError,
  DEFAULT_AUTHOR,
  buildAssetFilename,
  buildAssetPath,
  buildPostPath,
  extractLocalReferences,
  generateAssetPrefix,
  isPathWithin,
  isSafeRepoPath,
  isValidBlogDate,
  isValidYear,
  normalizeLocalReference,
  parseAssetUploadBody,
  parseFrontmatter,
  parsePostFrontmatter,
  parsePostPath,
  parsePostSource,
  parseSavePostBody,
  sanitizeAssetBaseName,
  sanitizeSlug,
  serializeFrontmatter,
  serializePostSource,
  validateAssetUpload,
  validateColumnAssignment,
  validateImageReferences,
  validateSlug,
} from "./contentSchemas";

const contentBase = "src/content/blog";

const baseFrontmatter = {
  title: "同余方程与不定方程",
  description: "同余方程与不定方程的概念和相关定理的证明",
  pubDate: "2025-12-18T19:34:00+08:00",
};

function expectValidationError(fn: () => unknown): ContentValidationError {
  try {
    fn();
  } catch (error) {
    expect(error).toBeInstanceOf(ContentValidationError);
    return error as ContentValidationError;
  }
  throw new Error("Expected ContentValidationError to be thrown");
}

function toBase64(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) {
    binary += String.fromCharCode(byte);
  }
  return btoa(binary);
}

describe("isValidBlogDate", () => {
  it("accepts date-only and ISO datetime values", () => {
    expect(isValidBlogDate("2025-12-18")).toBe(true);
    expect(isValidBlogDate("2025-12-18T19:34:00+08:00")).toBe(true);
    expect(isValidBlogDate("2025-12-18T19:34:00Z")).toBe(true);
    expect(isValidBlogDate("2025-12-18T19:34Z")).toBe(true);
    expect(isValidBlogDate("2025-12-18T19:34:00.123+08:00")).toBe(true);
  });

  it("rejects invalid or unsupported date formats", () => {
    expect(isValidBlogDate("")).toBe(false);
    expect(isValidBlogDate("2025-02-30")).toBe(false);
    expect(isValidBlogDate("2025-13-01")).toBe(false);
    expect(isValidBlogDate("2025-12-18T25:00:00+08:00")).toBe(false);
    expect(isValidBlogDate("2025-12-18T19:34:00")).toBe(false);
    expect(isValidBlogDate("2025/12/18")).toBe(false);
    expect(isValidBlogDate("not-a-date")).toBe(false);
  });
});

describe("postFrontmatterSchema / parsePostFrontmatter", () => {
  it("applies defaults and omits empty optional fields", () => {
    const parsed = parsePostFrontmatter({
      ...baseFrontmatter,
      updatedDate: "",
      heroImage: "",
      tags: [],
      column: { slug: "  ", order: 1 },
      changelog: [],
    });

    expect(parsed).toEqual({
      title: baseFrontmatter.title,
      description: baseFrontmatter.description,
      pubDate: baseFrontmatter.pubDate,
      updatedDate: undefined,
      changelog: undefined,
      heroImage: undefined,
      tags: undefined,
      column: undefined,
      draft: false,
      author: DEFAULT_AUTHOR,
      comments: true,
    });
  });

  it("trims tags, drops empty tags and keeps column reference", () => {
    const parsed = parsePostFrontmatter({
      ...baseFrontmatter,
      tags: [" 算法竞赛 ", "", "赛后总结"],
      column: { slug: " max-flow ", order: 2 },
      draft: true,
      author: "Someone",
      comments: false,
      heroImage: "./hero.jpg",
      updatedDate: "2025-12-20",
      changelog: [{ date: "2025-12-20", note: "补充证明" }],
    });

    expect(parsed.tags).toEqual(["算法竞赛", "赛后总结"]);
    expect(parsed.column).toEqual({ slug: "max-flow", order: 2 });
    expect(parsed.draft).toBe(true);
    expect(parsed.author).toBe("Someone");
    expect(parsed.comments).toBe(false);
    expect(parsed.heroImage).toBe("./hero.jpg");
    expect(parsed.updatedDate).toBe("2025-12-20");
    expect(parsed.changelog).toEqual([{ date: "2025-12-20", note: "补充证明" }]);
  });

  it("reports Chinese validation messages", () => {
    const error = expectValidationError(() =>
      parsePostFrontmatter({
        title: " ",
        description: "",
        pubDate: "2025-13-01",
        tags: [""],
        column: { slug: "max-flow", order: 0 },
        draft: "yes",
      }),
    );

    expect(error.message).toContain("标题不能为空");
    expect(error.message).toContain("摘要不能为空");
    expect(error.message).toContain("日期格式无效");
    expect(error.issues.some((issue) => issue.startsWith("column.order："))).toBe(
      true,
    );
    expect(error.issues.some((issue) => issue.includes("专栏顺序必须为正整数"))).toBe(
      true,
    );
    expect(error.issues.some((issue) => issue.includes("草稿标记必须是布尔值"))).toBe(
      true,
    );
  });

  it("rejects heroImage without ./ prefix and invalid column order types", () => {
    expect(() =>
      parsePostFrontmatter({ ...baseFrontmatter, heroImage: "hero.jpg" }),
    ).toThrow(/heroImage 必须使用 \.\/文件名 格式/);
    expect(() =>
      parsePostFrontmatter({
        ...baseFrontmatter,
        column: { slug: "max-flow", order: 1.5 },
      }),
    ).toThrow(/专栏顺序必须为整数/);
    expect(() =>
      parsePostFrontmatter({
        ...baseFrontmatter,
        column: { slug: "max-flow", order: "1" },
      }),
    ).toThrow(/专栏顺序必须是数字/);
  });

  it("requires frontmatter to be an object", () => {
    expect(() => parsePostFrontmatter("text")).toThrow(ContentValidationError);
    expect(() => parsePostFrontmatter(null)).toThrow(ContentValidationError);
  });
});

describe("parseFrontmatter / serializeFrontmatter", () => {
  it("parses existing frontmatter YAML", () => {
    const parsed = parseFrontmatter(
      [
        "title: '最大流(Edmonds-Karp算法)'",
        "description: '最大流(Edmonds-Karp算法)'",
        'pubDate: "2025-11-18T19:34:00+08:00"',
        'heroImage: "./hero.jpg"',
        'tags: ["算法竞赛","算法学习笔记"]',
        "column:",
        '  slug: "max-flow"',
        "  order: 1",
      ].join("\n"),
    );

    expect(parsed.title).toBe("最大流(Edmonds-Karp算法)");
    expect(parsed.tags).toEqual(["算法竞赛", "算法学习笔记"]);
    expect(parsed.column).toEqual({ slug: "max-flow", order: 1 });
    expect(parsed.draft).toBe(false);
    expect(parsed.author).toBe(DEFAULT_AUTHOR);
    expect(parsed.comments).toBe(true);
  });

  it("throws on invalid YAML or non-object frontmatter", () => {
    expect(() => parseFrontmatter("title: [unclosed")).toThrow(
      ContentValidationError,
    );
    expect(() => parseFrontmatter("")).toThrow(/frontmatter 不能为空/);
    expect(() => parseFrontmatter("- a\n- b")).toThrow(
      /frontmatter 必须是键值对象/,
    );
  });

  it("serializes fields in the existing order and omits defaults", () => {
    const yaml = serializeFrontmatter({
      title: "标题: 带冒号",
      description: "摘要",
      pubDate: "2026-01-02T03:04:05+08:00",
      updatedDate: "2026-01-03",
      changelog: [{ date: "2026-01-03", note: "补充内容" }],
      heroImage: "./hero.jpg",
      tags: ["算法竞赛", "数论"],
      column: { slug: "max-flow", order: 3 },
      draft: false,
      author: DEFAULT_AUTHOR,
      comments: true,
    });

    expect(yaml).toBe(
      [
        "title: '标题: 带冒号'",
        "description: '摘要'",
        'pubDate: "2026-01-02T03:04:05+08:00"',
        "updatedDate: '2026-01-03'",
        "changelog:",
        '  - date: "2026-01-03"',
        "    note: '补充内容'",
        'heroImage: "./hero.jpg"',
        'tags: ["算法竞赛", "数论"]',
        "column:",
        "  slug: 'max-flow'",
        "  order: 3",
      ].join("\n"),
    );
    expect(yaml).not.toContain("draft:");
    expect(yaml).not.toContain("author:");
    expect(yaml).not.toContain("comments:");
  });

  it("emits non-default draft, author and comments", () => {
    const yaml = serializeFrontmatter({
      ...baseFrontmatter,
      draft: true,
      author: "Other Author",
      comments: false,
    });

    expect(yaml).toContain("\ndraft: true");
    expect(yaml).toContain("\nauthor: 'Other Author'");
    expect(yaml).toContain("\ncomments: false");
    expect(yaml.indexOf("draft:")).toBeLessThan(yaml.indexOf("author:"));
    expect(yaml.indexOf("author:")).toBeLessThan(yaml.indexOf("comments:"));
  });

  it("round-trips frontmatter values", () => {
    const frontmatter = parsePostFrontmatter({
      ...baseFrontmatter,
      updatedDate: "2026-01-03",
      changelog: [{ date: "2026-01-03", note: "补充内容" }],
      heroImage: "./hero.jpg",
      tags: ["算法竞赛", "数论"],
      column: { slug: "max-flow", order: 3 },
      draft: true,
      author: "Other Author",
      comments: false,
    });

    expect(parseFrontmatter(serializeFrontmatter(frontmatter))).toEqual(
      frontmatter,
    );
  });
});

describe("parsePostSource / serializePostSource", () => {
  const source = [
    "---",
    "title: '示例文章'",
    "description: '示例摘要'",
    'pubDate: "2025-12-18T19:34:00+08:00"',
    'heroImage: "./hero.jpg"',
    'tags: ["数学","数论"]',
    "---",
    "",
    "## 第一节",
    "",
    "正文内容",
    "",
  ].join("\n");

  it("parses frontmatter and body, stripping the leading blank line", () => {
    const parsed = parsePostSource(source, { format: "md" });

    expect(parsed.frontmatter.title).toBe("示例文章");
    expect(parsed.frontmatter.tags).toEqual(["数学", "数论"]);
    expect(parsed.body).toBe("## 第一节\n\n正文内容");
    expect(parsed.frontmatterRaw).toContain("title: '示例文章'");
    expect(parsed.format).toBe("md");
  });

  it("supports CRLF, BOM and mdx format", () => {
    const crlf = `\uFEFF${source.replace(/\n/g, "\r\n")}`;
    const parsed = parsePostSource(crlf, { format: "mdx" });

    expect(parsed.frontmatter.title).toBe("示例文章");
    expect(parsed.body).toBe("## 第一节\n\n正文内容");
    expect(parsed.format).toBe("mdx");
  });

  it("throws when frontmatter is missing or invalid", () => {
    expect(() => parsePostSource("# 没有 frontmatter")).toThrow(
      /缺少 frontmatter/,
    );
    expect(() =>
      parsePostSource("---\ntitle: '只有标题'\n---\n正文"),
    ).toThrow(ContentValidationError);
  });

  it("keeps body separators and round-trips source", () => {
    const body = "## 第一节\n\n---\n\n第二段";
    const serialized = serializePostSource(
      parsePostFrontmatter({ ...baseFrontmatter, tags: ["数学"] }),
      body,
    );

    expect(serialized.startsWith("---\ntitle: '")).toBe(true);
    expect(serialized).toContain("---\n\n## 第一节\n\n---\n\n第二段\n");

    const reparsed = parsePostSource(serialized);
    expect(reparsed.frontmatter.tags).toEqual(["数学"]);
    expect(reparsed.body).toBe(body);
  });

  it("serializes empty body without trailing blank lines", () => {
    expect(
      serializePostSource(parsePostFrontmatter(baseFrontmatter), "  \n\n"),
    ).toBe(
      [
        "---",
        "title: '同余方程与不定方程'",
        "description: '同余方程与不定方程的概念和相关定理的证明'",
        'pubDate: "2025-12-18T19:34:00+08:00"',
        "---",
      ].join("\n") + "\n",
    );
  });
});

describe("slug validation", () => {
  it("accepts existing-style slugs including Chinese and spaces", () => {
    expect(validateSlug("Codeforces Round 1063 (Div. 2)赛后总结")).toEqual({
      ok: true,
      slug: "Codeforces Round 1063 (Div. 2)赛后总结",
      changed: false,
    });
    expect(validateSlug("同余方程与不定方程").ok).toBe(true);
    expect(validateSlug("最大流(Edmonds-Karp算法)").ok).toBe(true);
  });

  it("rejects empty or all-illegal slugs", () => {
    const result = validateSlug("  /\\:*?\"<>| . ");
    expect(result.ok).toBe(false);
    expect(result.slug).toBe("");
    expect(result.message).toContain("slug 不能为空");
  });

  it("suggests sanitized slug when input contains illegal characters", () => {
    const result = validateSlug("a/b:c");
    expect(result).toEqual({
      ok: false,
      slug: "abc",
      changed: true,
      suggested: "abc",
      message: "slug 包含非法字符或首尾空格/点号，建议使用「abc」",
    });

    expect(validateSlug("../escape").suggested).toBe("escape");
    expect(validateSlug(" .hidden. ").suggested).toBe("hidden");
    expect(validateSlug("..").ok).toBe(false);
  });

  it("limits slug length to 80 characters", () => {
    const longSlug = "a".repeat(81);
    const result = validateSlug(longSlug);
    expect(result.ok).toBe(false);
    expect(result.changed).toBe(true);
    expect(result.suggested).toBe("a".repeat(80));
    expect(result.message).toContain("slug 不能超过 80 个字符");
  });

  it("sanitizes without throwing", () => {
    expect(sanitizeSlug("  foo/bar? ")).toBe("foobar");
    expect(sanitizeSlug(".")).toBe("");
    expect(sanitizeSlug(`${"中".repeat(90)}`)).toHaveLength(80);
  });
});

describe("path helpers", () => {
  it("validates years", () => {
    expect(isValidYear("2026")).toBe(true);
    expect(isValidYear("1999")).toBe(true);
    expect(isValidYear("26")).toBe(false);
    expect(isValidYear("abcd")).toBe(false);
    expect(isValidYear(" 2026")).toBe(false);
  });

  it("builds post paths and rejects invalid input", () => {
    expect(buildPostPath(contentBase, "2026", "我的文章")).toBe(
      "src/content/blog/2026/我的文章/index.md",
    );
    expect(buildPostPath(contentBase, "2026", "my-post", "mdx")).toBe(
      "src/content/blog/2026/my-post/index.mdx",
    );

    expect(() => buildPostPath(contentBase, "26", "post")).toThrow(
      /年份必须是四位数字/,
    );
    expect(() => buildPostPath(contentBase, "2026", "../escape")).toThrow(
      /slug 包含非法字符/,
    );
    expect(() => buildPostPath(contentBase, "2026", "")).toThrow(
      /slug 不能为空/,
    );
  });

  it("parses post paths", () => {
    expect(parsePostPath(contentBase, "src/content/blog/2026/foo/index.md")).toEqual({
      path: "src/content/blog/2026/foo/index.md",
      dir: "src/content/blog/2026/foo",
      year: "2026",
      slug: "foo",
      format: "md",
    });
    expect(
      parsePostPath(contentBase, "src/content/blog/2026/foo/index.mdx")?.format,
    ).toBe("mdx");

    expect(parsePostPath(contentBase, "src/content/blog/2026/foo/other.md")).toBeNull();
    expect(parsePostPath(contentBase, "src/content/blog/2026/index.md")).toBeNull();
    expect(parsePostPath(contentBase, "src/content/blog/2026/../x/index.md")).toBeNull();
    expect(parsePostPath(contentBase, "src/content/other/2026/foo/index.md")).toBeNull();
    expect(parsePostPath(contentBase, "/src/content/blog/2026/foo/index.md")).toBeNull();
    expect(parsePostPath(contentBase, "src/content/blog/26/foo/index.md")).toBeNull();
  });

  it("checks path safety and containment", () => {
    expect(isSafeRepoPath("src/content/blog/2026/a/index.md")).toBe(true);
    expect(isSafeRepoPath("/abs")).toBe(false);
    expect(isSafeRepoPath("a//b")).toBe(false);
    expect(isSafeRepoPath("a/./b")).toBe(false);
    expect(isSafeRepoPath("a/../b")).toBe(false);
    expect(isSafeRepoPath("a\\b")).toBe(false);

    expect(isPathWithin(contentBase, "src/content/blog/2026/a/index.md")).toBe(true);
    expect(isPathWithin(contentBase, "src/content/blog")).toBe(true);
    expect(isPathWithin(contentBase, "src/content/blogger/a")).toBe(false);
  });

  it("builds asset paths next to the post file", () => {
    expect(
      buildAssetPath("src/content/blog/2026/foo/index.md", "abc-hero.webp"),
    ).toBe("src/content/blog/2026/foo/abc-hero.webp");
    expect(() =>
      buildAssetPath("src/content/blog/2026/foo/readme.md", "abc-hero.webp"),
    ).toThrow(/文章路径不合法/);
    expect(() =>
      buildAssetPath("src/content/blog/2026/foo/index.md", "../evil.png"),
    ).toThrow(/图片文件名不合法/);
  });
});

describe("asset upload validation", () => {
  const validPng = toBase64(new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]));
  const postPath = "src/content/blog/2026/my-post/index.md";

  it("builds deterministic safe filenames", () => {
    expect(
      buildAssetFilename({
        filename: "我的 图片 (1).PNG",
        contentType: "image/png",
        prefix: "abc123",
      }),
    ).toBe("abc123-我的-图片-1.png");
    expect(
      buildAssetFilename({
        filename: "C:\\Users\\me\\photo.jpeg",
        contentType: "image/jpeg",
        prefix: "p1",
      }),
    ).toBe("p1-photo.jpg");
    expect(
      buildAssetFilename({
        filename: "....",
        contentType: "image/webp",
        prefix: "p2",
      }),
    ).toBe("p2-image.webp");
    expect(
      buildAssetFilename({
        filename: "x".repeat(200) + ".png",
        contentType: "image/png",
        prefix: "prefix123456",
      }),
    ).toBe(`prefix123456-${"x".repeat(60)}.png`);
    expect(() =>
      buildAssetFilename({
        filename: "a.svg",
        contentType: "image/svg+xml",
        prefix: "p3",
      }),
    ).toThrow(/不支持的图片类型/);
  });

  it("sanitizes base names and generates prefixes", () => {
    expect(sanitizeAssetBaseName("../../a b.png")).toBe("a-b");
    expect(sanitizeAssetBaseName("")).toBe("image");
    expect(sanitizeAssetBaseName(".hidden")).toBe("hidden");
    expect(generateAssetPrefix()).toMatch(/^[a-z0-9]{4,12}$/);
  });

  it("accepts a valid upload and returns decoded bytes", () => {
    const result = validateAssetUpload(
      {
        path: postPath,
        filename: "hero.png",
        contentType: "image/png",
        dataBase64: validPng,
      },
      contentBase,
      { prefix: "abc123" },
    );

    expect(result).toMatchObject({
      postPath,
      postDir: "src/content/blog/2026/my-post",
      assetPath: "src/content/blog/2026/my-post/abc123-hero.png",
      filename: "abc123-hero.png",
      contentType: "image/png",
      size: 8,
    });
    expect(Array.from(result.bytes)).toEqual([137, 80, 78, 71, 13, 10, 26, 10]);
  });

  it("rejects unsupported types, invalid base64 and traversal paths", () => {
    expect(() =>
      validateAssetUpload(
        {
          path: postPath,
          filename: "a.svg",
          contentType: "image/svg+xml",
          dataBase64: validPng,
        },
        contentBase,
      ),
    ).toThrow(/不支持的图片类型/);

    expect(() =>
      validateAssetUpload(
        {
          path: postPath,
          filename: "a.png",
          contentType: "image/png",
          dataBase64: "not base64!",
        },
        contentBase,
      ),
    ).toThrow(/图片数据不是合法的 Base64/);

    expect(() =>
      validateAssetUpload(
        {
          path: "src/content/blog/2026/../../evil/index.md",
          filename: "a.png",
          contentType: "image/png",
          dataBase64: validPng,
        },
        contentBase,
      ),
    ).toThrow(/文章路径不合法/);

    expect(() =>
      validateAssetUpload(
        {
          path: "src/content/blog/2026/post/other.md",
          filename: "a.png",
          contentType: "image/png",
          dataBase64: validPng,
        },
        contentBase,
      ),
    ).toThrow(/文章路径不合法/);
  });

  it("rejects empty or oversized images", () => {
    expect(() =>
      validateAssetUpload(
        {
          path: postPath,
          filename: "a.png",
          contentType: "image/png",
          dataBase64: "====",
        },
        contentBase,
      ),
    ).toThrow(ContentValidationError);

    const oversizedBytes = new Uint8Array(ASSET_MAX_BYTES + 1);
    const oversizedBase64 = toBase64(oversizedBytes);
    expect(() =>
      validateAssetUpload(
        {
          path: postPath,
          filename: "big.png",
          contentType: "image/png",
          dataBase64: oversizedBase64,
        },
        contentBase,
      ),
    ).toThrow(/图片大小不能超过 5 MB/);
  });

  it("validates upload body fields", () => {
    expect(() => parseAssetUploadBody({})).toThrow(/上传参数无效/);
    expect(() =>
      parseAssetUploadBody({
        path: postPath,
        filename: "a.png",
        contentType: "image/png",
        dataBase64: "",
      }),
    ).toThrow(/图片数据不能为空/);
  });
});

describe("image reference validation", () => {
  it("extracts local markdown, html and reference-definition links", () => {
    const body = [
      "![封面](./hero.jpg)",
      "![带标题](./cover.png \"标题\")",
      "[附件](./file.pdf)",
      '<img src="./inline.webp" alt="x" />',
      "[ref]: ./ref.png",
      "![远程](https://example.com/a.png)",
      "[锚点](#section)",
      "![子目录](./sub/a.png)",
    ].join("\n");

    expect(extractLocalReferences(body)).toEqual([
      "./hero.jpg",
      "./cover.png",
      "./file.pdf",
      "./inline.webp",
      "./ref.png",
      "./sub/a.png",
    ]);
  });

  it("normalizes local references", () => {
    expect(normalizeLocalReference("./hero.jpg")).toBe("hero.jpg");
    expect(normalizeLocalReference("./my%20image.png?v=1#top")).toBe(
      "my image.png",
    );
    expect(normalizeLocalReference("./../secret.png")).toBeNull();
    expect(normalizeLocalReference("./sub/a.png")).toBeNull();
    expect(normalizeLocalReference("./")).toBeNull();
    expect(normalizeLocalReference("hero.jpg")).toBeNull();
    expect(normalizeLocalReference("./%E0%A4%A")).toBeNull();
  });

  it("reports missing or invalid hero and body references", () => {
    expect(
      validateImageReferences({
        heroImage: "./hero.jpg",
        body: "![a](./hero.jpg)\n![b](./missing.png)",
        availableFiles: ["hero.jpg"],
      }),
    ).toEqual(["正文引用的文件不存在：./missing.png"]);

    expect(
      validateImageReferences({
        heroImage: "./missing.jpg",
        body: "![a](./sub/a.png)\n![b](./../evil.png)",
        availableFiles: ["hero.jpg"],
      }),
    ).toEqual([
      "heroImage 引用的文件不存在：./missing.jpg",
      "正文引用不合法：./sub/a.png，仅支持同目录的 ./文件名",
      "正文引用不合法：./../evil.png，仅支持同目录的 ./文件名",
    ]);

    expect(
      validateImageReferences({
        heroImage: "./hero.jpg",
        body: "![a](./hero.jpg)\n![remote](https://example.com/a.png)",
        availableFiles: new Set(["hero.jpg"]),
      }),
    ).toEqual([]);
  });
});

describe("validateColumnAssignment", () => {
  const existingPosts = [
    {
      path: "src/content/blog/2025/a/index.md",
      title: "文章 A",
      column: { slug: "max-flow", order: 1 },
    },
    {
      path: "src/content/blog/2025/b/index.md",
      title: "文章 B",
      column: { slug: "essays", order: 1 },
    },
  ];

  it("returns no issues when column is omitted", () => {
    expect(
      validateColumnAssignment({
        column: undefined,
        knownColumnSlugs: ["max-flow"],
        existingPosts,
      }),
    ).toEqual([]);
  });

  it("accepts known columns with unique order", () => {
    expect(
      validateColumnAssignment({
        column: { slug: "max-flow", order: 2 },
        knownColumnSlugs: ["max-flow", "essays"],
        existingPosts,
      }),
    ).toEqual([]);
  });

  it("reports unknown column, invalid order and duplicate order", () => {
    expect(
      validateColumnAssignment({
        column: { slug: "unknown", order: 1 },
        knownColumnSlugs: ["max-flow", "essays"],
        existingPosts,
      }),
    ).toEqual(["专栏不存在：unknown"]);

    expect(
      validateColumnAssignment({
        column: { slug: "max-flow", order: 1 },
        knownColumnSlugs: ["max-flow", "essays"],
        existingPosts,
      }),
    ).toEqual(["专栏「max-flow」的顺序 1 已被文章「文章 A」占用"]);

    expect(
      validateColumnAssignment({
        column: { slug: "max-flow", order: 0 },
        knownColumnSlugs: ["max-flow"],
        existingPosts,
      }),
    ).toContain("专栏顺序必须为正整数");
  });

  it("excludes the current post when editing itself", () => {
    expect(
      validateColumnAssignment({
        column: { slug: "max-flow", order: 1 },
        knownColumnSlugs: ["max-flow"],
        existingPosts,
        currentPath: "src/content/blog/2025/a/index.md",
      }),
    ).toEqual([]);
  });

  it("falls back to path in conflict message when title is missing", () => {
    expect(
      validateColumnAssignment({
        column: { slug: "essays", order: 1 },
        knownColumnSlugs: ["essays"],
        existingPosts: [
          {
            path: "src/content/blog/2025/b/index.md",
            column: { slug: "essays", order: 1 },
          },
        ],
      }),
    ).toEqual([
      "专栏「essays」的顺序 1 已被文章「src/content/blog/2025/b/index.md」占用",
    ]);
  });
});

describe("parseSavePostBody", () => {
  it("normalizes optional empty fields", () => {
    const parsed = parseSavePostBody({
      slug: "my-post",
      year: "2026",
      frontmatter: baseFrontmatter,
      body: "正文",
      path: "",
      baseSha: "",
    });

    expect(parsed).toEqual({
      slug: "my-post",
      year: "2026",
      frontmatter: baseFrontmatter,
      body: "正文",
      path: undefined,
      baseSha: undefined,
    });
  });

  it("rejects invalid body shapes with Chinese messages", () => {
    expect(() => parseSavePostBody({ slug: 1, year: "2026" })).toThrow(
      /保存参数无效/,
    );
    expect(() =>
      parseSavePostBody({
        slug: "a",
        year: 2026,
        frontmatter: {},
        body: 1,
      }),
    ).toThrow(/年份必须是字符串/);
  });
});
