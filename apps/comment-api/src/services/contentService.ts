import { createHttpError } from "../http/errors";
import {
  ContentValidationError,
  buildPostPath,
  getPostDir,
  isValidYear,
  parsePostFrontmatter,
  parsePostPath,
  parsePostSource,
  parseSavePostBody,
  serializePostSource,
  validateAssetUpload,
  validateColumnAssignment,
  validateImageReferences,
  validateSlug,
  type ColumnReference,
  type PostFormat,
  type PostFrontmatter,
} from "../validation/contentSchemas";
import { GithubError, type GithubService, type GithubTreeEntry } from "./githubService";

export interface ContentColumn {
  slug: string;
  title: string;
  description: string;
  order: number;
}

export interface ContentMeta {
  years: string[];
  columns: ContentColumn[];
}

export interface AdminPostSummary {
  path: string;
  year: string;
  slug: string;
  title: string;
  description: string;
  pubDate: string;
  updatedDate?: string;
  tags: string[];
  column?: ColumnReference;
  draft: boolean;
  format: PostFormat;
  /** 现有文件无法解析时填充，列表仍会展示该条目便于排查 */
  parseError?: string;
}

export interface AdminPostImage {
  filename: string;
  ref: string;
  path: string;
  url: string;
}

export interface AdminPostDetail {
  path: string;
  year: string;
  slug: string;
  format: PostFormat;
  sha: string;
  frontmatter: PostFrontmatter;
  frontmatterRaw: string;
  body: string;
  raw: string;
  images: AdminPostImage[];
}

export interface SavePostResult {
  path: string;
  year: string;
  slug: string;
  format: PostFormat;
  sha: string;
  commitSha: string;
}

export interface UploadAssetResult {
  ref: string;
  filename: string;
  path: string;
  sha: string;
  commitSha: string;
}

export interface ContentService {
  getMeta(): Promise<ContentMeta>;
  listPosts(): Promise<AdminPostSummary[]>;
  getPost(path: string): Promise<AdminPostDetail>;
  savePost(input: unknown): Promise<SavePostResult>;
  uploadAsset(input: unknown): Promise<UploadAssetResult>;
}

export interface CreateContentServiceOptions {
  github: GithubService;
  contentBase: string;
  /** 仓库全名 owner/name，用于拼接图片原始地址 */
  repo: string;
  /** 目标分支，用于拼接图片原始地址 */
  branch: string;
  /** 专栏定义文件在仓库内的路径 */
  columnsPath?: string;
  now?: () => number;
}

const DEFAULT_COLUMNS_PATH = "src/features/columns/data/columns.ts";
const IMAGE_EXTENSION_PATTERN = /\.(?:png|jpe?g|webp|gif|svg|avif)$/i;
const READ_CONCURRENCY = 8;
const SHANGHAI_OFFSET_MS = 8 * 60 * 60 * 1000;

export function createContentService({
  github,
  contentBase,
  repo,
  branch,
  columnsPath = DEFAULT_COLUMNS_PATH,
  now = Date.now,
}: CreateContentServiceOptions): ContentService {
  const rawBaseUrl = `https://raw.githubusercontent.com/${repo}/${branch
    .split("/")
    .map(encodeURIComponent)
    .join("/")}`;

  function buildRawUrl(repoPath: string) {
    return `${rawBaseUrl}/${repoPath
      .split("/")
      .map(encodeURIComponent)
      .join("/")}`;
  }

  function currentYear() {
    return String(new Date(now() + SHANGHAI_OFFSET_MS).getUTCFullYear());
  }

  async function loadColumns(): Promise<ContentColumn[]> {
    let file;
    try {
      file = await github.getFile(columnsPath);
    } catch (error) {
      if (error instanceof GithubError && error.kind === "not_found") {
        console.error("Columns definition file not found", { path: columnsPath });
        return [];
      }
      throw error;
    }

    if (!file) {
      console.error("Columns definition file not found", { path: columnsPath });
      return [];
    }

    try {
      return parseColumnDefinitions(file.text);
    } catch (error) {
      console.error("Failed to parse columns definition", {
        path: columnsPath,
        message: error instanceof Error ? error.message : String(error),
      });
      return [];
    }
  }

  async function buildSummaries(entries: GithubTreeEntry[]): Promise<AdminPostSummary[]> {
    const postEntries = entries.flatMap((entry) => {
      if (entry.type !== "blob") {
        return [];
      }
      const info = parsePostPath(contentBase, entry.path);
      return info ? [{ entry, info }] : [];
    });

    // 用 GraphQL 一次批量取回所有文章内容，避免逐文件读取耗尽 Worker 子请求额度
    const blobTexts = await github.getBlobTexts(
      postEntries.map(({ entry }) => entry.sha),
    );

    const summaries = await mapWithConcurrency(
      postEntries,
      READ_CONCURRENCY,
      async ({ entry, info }): Promise<AdminPostSummary | null> => {
        const base = {
          path: info.path,
          year: info.year,
          slug: info.slug,
          format: info.format,
        };

        let text = blobTexts.get(entry.sha) ?? null;
        if (text === null) {
          // GraphQL 未返回内容（如二进制 blob）时回退到单文件读取
          const file = await github.getFile(entry.path);
          if (!file) {
            return null;
          }
          text = file.text;
        }

        try {
          const parsed = parsePostSource(text, { format: info.format });
          const summary: AdminPostSummary = {
            ...base,
            title: parsed.frontmatter.title,
            description: parsed.frontmatter.description,
            pubDate: parsed.frontmatter.pubDate,
            tags: parsed.frontmatter.tags ?? [],
            draft: parsed.frontmatter.draft,
          };
          if (parsed.frontmatter.updatedDate) {
            summary.updatedDate = parsed.frontmatter.updatedDate;
          }
          if (parsed.frontmatter.column) {
            summary.column = parsed.frontmatter.column;
          }
          return summary;
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error);
          console.error("Failed to parse blog post", { path: info.path, message });
          return {
            ...base,
            title: info.slug,
            description: "",
            pubDate: "",
            tags: [],
            draft: true,
            parseError: message,
          };
        }
      },
    );

    return summaries
      .filter((summary): summary is AdminPostSummary => summary !== null)
      .sort((left, right) => {
        if (left.pubDate !== right.pubDate) {
          return left.pubDate < right.pubDate ? 1 : -1;
        }
        return left.path.localeCompare(right.path);
      });
  }

  async function getMeta(): Promise<ContentMeta> {
    const [tree, columns] = await Promise.all([github.getTree(), loadColumns()]);
    const years = new Set<string>([currentYear()]);
    for (const entry of tree) {
      if (entry.type !== "blob") {
        continue;
      }
      const info = parsePostPath(contentBase, entry.path);
      if (info) {
        years.add(info.year);
      }
    }

    return {
      years: [...years].sort((left, right) => right.localeCompare(left)),
      columns,
    };
  }

  async function listPosts(): Promise<AdminPostSummary[]> {
    const tree = await github.getTree();
    return buildSummaries(tree);
  }

  async function getPost(path: string): Promise<AdminPostDetail> {
    const info = parsePostPath(contentBase, path);
    if (!info) {
      throw new ContentValidationError(
        "文章路径不合法，必须位于内容目录下的 <年份>/<slug>/index.md",
      );
    }

    const [file, tree] = await Promise.all([
      github.getFile(info.path),
      github.getTree(),
    ]);
    if (!file) {
      throw createHttpError(404, "NOT_FOUND", "文章不存在");
    }

    const parsed = parsePostSource(file.text, { format: info.format });
    const images = tree
      .filter((entry) => {
        if (entry.type !== "blob" || getPostDir(entry.path) !== info.dir) {
          return false;
        }
        const filename = entry.path.slice(info.dir.length + 1);
        return (
          filename.length > 0 &&
          !filename.includes("/") &&
          IMAGE_EXTENSION_PATTERN.test(filename)
        );
      })
      .map((entry) => {
        const filename = entry.path.slice(info.dir.length + 1);
        return {
          filename,
          ref: `./${filename}`,
          path: entry.path,
          url: buildRawUrl(entry.path),
        };
      })
      .sort((left, right) => left.filename.localeCompare(right.filename));

    return {
      path: info.path,
      year: info.year,
      slug: info.slug,
      format: info.format,
      sha: file.sha,
      frontmatter: parsed.frontmatter,
      frontmatterRaw: parsed.frontmatterRaw,
      body: parsed.body,
      raw: file.text,
      images,
    };
  }

  async function savePost(input: unknown): Promise<SavePostResult> {
    const body = parseSavePostBody(input);

    const slugValidation = validateSlug(body.slug);
    if (!slugValidation.ok) {
      throw new ContentValidationError(slugValidation.message ?? "slug 不合法");
    }
    if (!isValidYear(body.year)) {
      throw new ContentValidationError("年份必须是四位数字，例如 2026");
    }

    const frontmatter = parsePostFrontmatter(body.frontmatter);

    let target: NonNullable<ReturnType<typeof parsePostPath>>;
    let isUpdate = false;
    let expectedSha: string | null = null;

    if (body.path) {
      const existing = parsePostPath(contentBase, body.path);
      if (!existing) {
        throw new ContentValidationError(
          "文章路径不合法，必须位于内容目录下的 <年份>/<slug>/index.md",
        );
      }
      if (existing.year !== body.year || existing.slug !== body.slug) {
        throw new ContentValidationError(
          "暂不支持修改已有文章的年份或 slug，如需调整请新建文章",
        );
      }
      if (!body.baseSha) {
        throw new ContentValidationError("缺少 baseSha，请刷新文章后重试");
      }
      target = existing;
      isUpdate = true;
      expectedSha = body.baseSha;
    } else {
      const newPath = buildPostPath(contentBase, body.year, body.slug, "md");
      const info = parsePostPath(contentBase, newPath);
      if (!info) {
        throw new ContentValidationError("文章路径不合法");
      }
      target = info;
      expectedSha = null;
    }

    const tree = await github.getTree();

    if (!isUpdate) {
      // 目录可能已由先上传的图片创建，这里只按 index.md/index.mdx 判断文章是否已存在
      const existingIndex = tree.find(
        (entry) =>
          entry.type === "blob" &&
          (entry.path === `${target.dir}/index.md` ||
            entry.path === `${target.dir}/index.mdx`),
      );
      if (existingIndex) {
        throw createHttpError(
          409,
          "CONFLICT",
          "同目录下已存在同名文章，请更换 slug 或直接编辑现有文章",
        );
      }
    }

    const issues: string[] = [];

    if (frontmatter.column) {
      const columns = await loadColumns();
      // 只有填写专栏时才需要读取全部文章以校验专栏顺序
      const existingPosts = await buildSummaries(tree);
      issues.push(
        ...validateColumnAssignment({
          column: frontmatter.column,
          knownColumnSlugs: columns.map((column) => column.slug),
          existingPosts: existingPosts.map((post) => ({
            path: post.path,
            title: post.title,
            column: post.column ?? null,
          })),
          currentPath: isUpdate ? target.path : undefined,
        }),
      );
    }

    const availableFiles = tree
      .filter(
        (entry) =>
          entry.type === "blob" &&
          getPostDir(entry.path) === target.dir &&
          entry.path.length > target.dir.length + 1 &&
          !entry.path.slice(target.dir.length + 1).includes("/"),
      )
      .map((entry) => entry.path.slice(target.dir.length + 1));

    issues.push(
      ...validateImageReferences({
        heroImage: frontmatter.heroImage,
        body: body.body,
        availableFiles,
      }),
    );

    if (issues.length > 0) {
      throw new ContentValidationError(
        `文章校验失败：${issues.join("；")}`,
        issues,
      );
    }

    const source = serializePostSource(frontmatter, body.body);
    const result = await github.commitChanges({
      message: `${isUpdate ? "docs(blog): update" : "docs(blog): add"} ${target.slug}`,
      changes: [{ path: target.path, content: source }],
      expectedShas: { [target.path]: expectedSha },
    });

    return {
      path: target.path,
      year: target.year,
      slug: target.slug,
      format: target.format,
      sha: result.files[0]?.blobSha ?? "",
      commitSha: result.commitSha,
    };
  }

  async function uploadAsset(input: unknown): Promise<UploadAssetResult> {
    const asset = validateAssetUpload(input, contentBase);
    const postInfo = parsePostPath(contentBase, asset.postPath);
    if (!postInfo) {
      throw new ContentValidationError(
        "文章路径不合法，必须位于内容目录下的 <年份>/<slug>/index.md",
      );
    }

    const result = await github.commitChanges({
      message: `docs(blog): add asset for ${postInfo.slug}`,
      changes: [{ path: asset.assetPath, content: asset.bytes }],
      expectedShas: { [asset.assetPath]: null },
    });

    return {
      ref: `./${asset.filename}`,
      filename: asset.filename,
      path: asset.assetPath,
      sha: result.files[0]?.blobSha ?? "",
      commitSha: result.commitSha,
    };
  }

  return { getMeta, listPosts, getPost, savePost, uploadAsset };
}

/**
 * 解析 `src/features/columns/data/columns.ts` 中的 `columnDefinitions` 数组。
 * 仅支持仓库内现有的对象字面量格式，解析失败由调用方降级为空数组。
 */
export function parseColumnDefinitions(source: string): ContentColumn[] {
  const declaration = /columnDefinitions[^=]*=\s*\[([\s\S]*?)\]\s*;/.exec(source);
  if (!declaration) {
    throw new Error("未找到 columnDefinitions 数组");
  }

  const blocks = declaration[1]?.match(/\{[\s\S]*?\}/g) ?? [];
  if (blocks.length === 0) {
    throw new Error("columnDefinitions 为空或格式无法解析");
  }

  const columns: ContentColumn[] = [];
  const seen = new Set<string>();

  for (const block of blocks) {
    const slug = readObjectString(block, "slug");
    const title = readObjectString(block, "title");
    const description = readObjectString(block, "description") ?? "";
    const orderMatch = /\border\s*:\s*(\d+)/.exec(block);

    if (!slug || !title || !orderMatch) {
      throw new Error("专栏定义缺少 slug/title/order 字段");
    }

    const order = Number(orderMatch[1]);
    if (!Number.isInteger(order) || order <= 0) {
      throw new Error(`专栏 ${slug} 的 order 必须为正整数`);
    }
    if (seen.has(slug)) {
      throw new Error(`专栏 slug 重复：${slug}`);
    }
    seen.add(slug);
    columns.push({ slug, title, description, order });
  }

  return columns.sort(
    (left, right) => left.order - right.order || left.slug.localeCompare(right.slug),
  );
}

function readObjectString(block: string, key: string): string | undefined {
  const match = new RegExp(`\\b${key}\\s*:\\s*(["'])([\\s\\S]*?)\\1`).exec(block);
  const value = match?.[2]?.trim();
  return value ? value : undefined;
}

async function mapWithConcurrency<T, R>(
  items: T[],
  limit: number,
  mapper: (item: T) => Promise<R>,
): Promise<R[]> {
  const results = new Array<R>(items.length);
  let nextIndex = 0;

  const workers = Array.from(
    { length: Math.min(Math.max(1, limit), items.length) },
    async () => {
      while (true) {
        const currentIndex = nextIndex;
        nextIndex += 1;
        if (currentIndex >= items.length) {
          return;
        }
        results[currentIndex] = await mapper(items[currentIndex] as T);
      }
    },
  );

  await Promise.all(workers);
  return results;
}
