import { Document, isMap, isScalar, isSeq, parse as parseYaml } from "yaml";
import { z } from "zod";

export const POST_FORMATS = ["md", "mdx"] as const;
export type PostFormat = (typeof POST_FORMATS)[number];

export const DEFAULT_AUTHOR = "AbelTomato";
export const SLUG_MAX_LENGTH = 80;
export const ASSET_MAX_BYTES = 5 * 1024 * 1024;
export const ASSET_FILENAME_MAX_LENGTH = 80;
export const ASSET_PREFIX_MAX_LENGTH = 12;
export const ASSET_BASE_NAME_MAX_LENGTH = 60;

export const ALLOWED_IMAGE_TYPES = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/webp": "webp",
  "image/gif": "gif",
} as const;

export type AllowedImageType = keyof typeof ALLOWED_IMAGE_TYPES;

export class ContentValidationError extends Error {
  readonly issues: string[];

  constructor(message: string, issues: string[] = []) {
    super(message);
    this.name = "ContentValidationError";
    this.issues = issues;
  }
}

/* -------------------------------------------------------------------------- */
/* 日期                                                                        */
/* -------------------------------------------------------------------------- */

const DATE_ONLY_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;
const ISO_DATETIME_PATTERN =
  /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2})(?:\.\d{1,3})?)?(Z|[+-]\d{2}:\d{2})$/;

function isValidCalendarDate(year: number, month: number, day: number) {
  const date = new Date(Date.UTC(year, month - 1, day));
  return (
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day
  );
}

/**
 * 与 `src/content.config.ts` 的 parseBlogDate 保持一致：
 * 支持 `YYYY-MM-DD`（按 +08:00 解析）与带时区的 ISO 时间。
 */
export function isValidBlogDate(value: string): boolean {
  const source = value.trim();

  const dateOnly = DATE_ONLY_PATTERN.exec(source);
  if (dateOnly) {
    return isValidCalendarDate(
      Number(dateOnly[1]),
      Number(dateOnly[2]),
      Number(dateOnly[3]),
    );
  }

  const iso = ISO_DATETIME_PATTERN.exec(source);
  if (!iso) {
    return false;
  }

  if (
    !isValidCalendarDate(Number(iso[1]), Number(iso[2]), Number(iso[3])) ||
    Number(iso[4]) > 23 ||
    Number(iso[5]) > 59 ||
    (iso[6] !== undefined && Number(iso[6]) > 59)
  ) {
    return false;
  }

  const offset = iso[7];
  if (offset && offset !== "Z") {
    const [offsetHour, offsetMinute] = offset.slice(1).split(":");
    if (Number(offsetHour) > 23 || Number(offsetMinute) > 59) {
      return false;
    }
  }

  return !Number.isNaN(new Date(source).getTime());
}

export const blogDateSchema = z
  .string({ error: "日期必须是字符串" })
  .trim()
  .min(1, "日期不能为空")
  .refine(
    isValidBlogDate,
    "日期格式无效，请使用 YYYY-MM-DD 或 YYYY-MM-DDTHH:mm:ss+08:00",
  );

/* -------------------------------------------------------------------------- */
/* frontmatter schema                                                          */
/* -------------------------------------------------------------------------- */

function emptyToUndefined(value: unknown) {
  if (typeof value === "string" && value.trim() === "") {
    return undefined;
  }
  return value;
}

export const columnReferenceSchema = z.object({
  slug: z
    .string({ error: "专栏标识必须是字符串" })
    .trim()
    .min(1, "专栏标识不能为空")
    .max(64, "专栏标识不能超过 64 个字符"),
  order: z
    .number({ error: "专栏顺序必须是数字" })
    .int("专栏顺序必须为整数")
    .positive("专栏顺序必须为正整数"),
});

export type ColumnReference = z.infer<typeof columnReferenceSchema>;

const optionalDateSchema = z.preprocess(emptyToUndefined, blogDateSchema.optional());

const heroImageSchema = z.preprocess(
  emptyToUndefined,
  z
    .string({ error: "heroImage 必须是字符串" })
    .trim()
    .max(255, "heroImage 不能超过 255 个字符")
    .refine(
      (value) => value.startsWith("./") && value.length > 2,
      "heroImage 必须使用 ./文件名 格式",
    )
    .optional(),
);

const tagSchema = z
  .string({ error: "标签必须是字符串" })
  .trim()
  .min(1, "标签不能为空")
  .max(50, "单个标签不能超过 50 个字符");

const tagsSchema = z
  .preprocess((value) => {
    if (!Array.isArray(value)) {
      return value;
    }
    return value
      .map((tag) => (typeof tag === "string" ? tag.trim() : tag))
      .filter((tag) => tag !== "");
  }, z.array(tagSchema).max(20, "标签数量不能超过 20 个").optional())
  .transform((value) => (value && value.length > 0 ? value : undefined));

const columnSchema = z.preprocess(
  (value) => {
    if (value === null || value === undefined) {
      return undefined;
    }
    if (typeof value === "object" && !Array.isArray(value)) {
      const record = value as Record<string, unknown>;
      const slug = record.slug;
      if (
        slug === undefined ||
        slug === null ||
        (typeof slug === "string" && slug.trim() === "")
      ) {
        return undefined;
      }
    }
    return value;
  },
  columnReferenceSchema.optional(),
);

const changelogEntrySchema = z.object({
  date: blogDateSchema,
  note: z
    .string({ error: "更新说明必须是字符串" })
    .trim()
    .min(1, "更新说明不能为空")
    .max(500, "更新说明不能超过 500 个字符"),
});

const changelogSchema = z.preprocess(
  (value) => (Array.isArray(value) && value.length === 0 ? undefined : value),
  z.array(changelogEntrySchema).max(50, "更新记录不能超过 50 条").optional(),
);

export const postFrontmatterSchema = z.object({
  title: z
    .string({ error: "标题必须是字符串" })
    .trim()
    .min(1, "标题不能为空")
    .max(200, "标题不能超过 200 个字符"),
  description: z
    .string({ error: "摘要必须是字符串" })
    .trim()
    .min(1, "摘要不能为空")
    .max(1000, "摘要不能超过 1000 个字符"),
  pubDate: blogDateSchema,
  updatedDate: optionalDateSchema,
  changelog: changelogSchema,
  heroImage: heroImageSchema,
  tags: tagsSchema,
  column: columnSchema,
  draft: z.boolean({ error: "草稿标记必须是布尔值" }).default(false),
  author: z
    .string({ error: "作者必须是字符串" })
    .trim()
    .min(1, "作者不能为空")
    .max(64, "作者不能超过 64 个字符")
    .default(DEFAULT_AUTHOR),
  comments: z.boolean({ error: "评论开关必须是布尔值" }).default(true),
});

export type PostFrontmatter = z.output<typeof postFrontmatterSchema>;

/** 序列化/保存时可传入的 frontmatter 形态：可选字段可省略，默认值会自动补齐 */
export interface PostFrontmatterInput {
  title: string;
  description: string;
  pubDate: string;
  updatedDate?: string;
  changelog?: Array<{ date: string; note: string }>;
  heroImage?: string;
  tags?: string[];
  column?: ColumnReference;
  draft?: boolean;
  author?: string;
  comments?: boolean;
}

export function formatZodIssues(error: z.ZodError): string[] {
  return error.issues.map((issue) => {
    const path = issue.path.map(String).join(".");
    const message = /[\u4e00-\u9fff]/.test(issue.message)
      ? issue.message
      : "格式不正确";
    return path ? `${path}：${message}` : message;
  });
}

export function parsePostFrontmatter(input: unknown): PostFrontmatter {
  const result = postFrontmatterSchema.safeParse(input);
  if (!result.success) {
    const issues = formatZodIssues(result.error);
    throw new ContentValidationError(
      `文章信息校验失败：${issues.join("；")}`,
      issues,
    );
  }
  return result.data;
}

/* -------------------------------------------------------------------------- */
/* frontmatter YAML 解析与序列化                                                */
/* -------------------------------------------------------------------------- */

export function parseFrontmatter(raw: string): PostFrontmatter {
  let data: unknown;
  try {
    data = parseYaml(raw);
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    throw new ContentValidationError("frontmatter YAML 解析失败", [detail]);
  }

  if (data === null || data === undefined) {
    throw new ContentValidationError("frontmatter 不能为空");
  }
  if (typeof data !== "object" || Array.isArray(data)) {
    throw new ContentValidationError("frontmatter 必须是键值对象");
  }

  return parsePostFrontmatter(data);
}

/**
 * 按现有文章字段顺序输出 frontmatter：
 * title、description、pubDate、updatedDate、changelog、heroImage、tags、column、draft、author、comments。
 * 与默认值相同的字段（draft=false、comments=true、author=AbelTomato）省略，避免编辑旧文章时产生无意义 diff。
 */
export function serializeFrontmatter(frontmatter: PostFrontmatterInput): string {
  const normalized = parsePostFrontmatter(frontmatter);
  const record: Record<string, unknown> = {
    title: normalized.title,
    description: normalized.description,
    pubDate: normalized.pubDate,
  };

  if (normalized.updatedDate) {
    record.updatedDate = normalized.updatedDate;
  }
  if (normalized.changelog && normalized.changelog.length > 0) {
    record.changelog = normalized.changelog.map((entry) => ({
      date: entry.date,
      note: entry.note,
    }));
  }
  if (normalized.heroImage) {
    record.heroImage = normalized.heroImage;
  }
  if (normalized.tags && normalized.tags.length > 0) {
    record.tags = [...normalized.tags];
  }
  if (normalized.column) {
    record.column = {
      slug: normalized.column.slug,
      order: normalized.column.order,
    };
  }
  if (normalized.draft) {
    record.draft = true;
  }
  if (normalized.author !== DEFAULT_AUTHOR) {
    record.author = normalized.author;
  }
  if (!normalized.comments) {
    record.comments = false;
  }

  const document = new Document(record);
  setScalarType(document.get("pubDate", true), "QUOTE_DOUBLE");
  setScalarType(document.get("heroImage", true), "QUOTE_DOUBLE");

  const tagsNode = document.get("tags", true);
  if (isSeq(tagsNode)) {
    tagsNode.flow = true;
    for (const item of tagsNode.items) {
      setScalarType(item, "QUOTE_DOUBLE");
    }
  }

  const changelogNode = document.get("changelog", true);
  if (isSeq(changelogNode)) {
    for (const entry of changelogNode.items) {
      if (isMap(entry)) {
        setScalarType(entry.get("date", true), "QUOTE_DOUBLE");
      }
    }
  }

  return document
    .toString({
      defaultStringType: "QUOTE_SINGLE",
      defaultKeyType: "PLAIN",
      lineWidth: 0,
      flowCollectionPadding: false,
    })
    .trimEnd();
}

function setScalarType(node: unknown, type: "QUOTE_DOUBLE" | "QUOTE_SINGLE") {
  if (isScalar(node)) {
    node.type = type;
  }
}

/* -------------------------------------------------------------------------- */
/* 文章源文件解析与序列化                                                       */
/* -------------------------------------------------------------------------- */

const FRONTMATTER_PATTERN =
  /^\uFEFF?---[ \t]*\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/;

export interface ParsedPostSource {
  frontmatter: PostFrontmatter;
  frontmatterRaw: string;
  body: string;
  format: PostFormat;
  raw: string;
}

function normalizeBody(body: string) {
  return body
    .replace(/\r\n/g, "\n")
    .replace(/^(?:[ \t]*\n)+/, "")
    .replace(/\s+$/, "");
}

export function parsePostSource(
  source: string,
  options: { format?: PostFormat } = {},
): ParsedPostSource {
  const text = source.replace(/^\uFEFF/, "");
  const match = FRONTMATTER_PATTERN.exec(text);
  if (!match) {
    throw new ContentValidationError(
      "文章缺少 frontmatter，文件需以 --- 开头",
    );
  }

  const frontmatterRaw = (match[1] ?? "").replace(/\r\n/g, "\n");
  const frontmatter = parseFrontmatter(frontmatterRaw);
  const body = normalizeBody(text.slice(match[0].length));

  return {
    frontmatter,
    frontmatterRaw,
    body,
    format: options.format ?? "md",
    raw: source,
  };
}

export function serializePostSource(
  frontmatter: PostFrontmatterInput,
  body: string,
): string {
  const yaml = serializeFrontmatter(frontmatter);
  const normalizedBody = normalizeBody(body);

  if (!normalizedBody) {
    return `---\n${yaml}\n---\n`;
  }

  return `---\n${yaml}\n---\n\n${normalizedBody}\n`;
}

/* -------------------------------------------------------------------------- */
/* slug 与年份                                                                  */
/* -------------------------------------------------------------------------- */

const ILLEGAL_SLUG_CHARACTERS = /[\\/:*?"<>|\u0000-\u001f\u007f]/g;

function stripSlug(value: string) {
  return value
    .replace(ILLEGAL_SLUG_CHARACTERS, "")
    .trim()
    .replace(/^\.+|\.+$/g, "")
    .trim();
}

export function sanitizeSlug(input: string): string {
  const cleaned = stripSlug(input);
  if (cleaned.length <= SLUG_MAX_LENGTH) {
    return cleaned;
  }
  return stripSlug(cleaned.slice(0, SLUG_MAX_LENGTH));
}

export interface SlugValidationResult {
  ok: boolean;
  slug: string;
  changed: boolean;
  message?: string;
  suggested?: string;
}

export function validateSlug(input: string): SlugValidationResult {
  const raw = typeof input === "string" ? input : "";
  const cleaned = stripSlug(raw);

  if (!cleaned) {
    return {
      ok: false,
      slug: "",
      changed: false,
      message: "slug 不能为空，且不能只包含非法字符",
    };
  }

  if (cleaned.length > SLUG_MAX_LENGTH) {
    const suggested = sanitizeSlug(raw);
    return {
      ok: false,
      slug: suggested,
      changed: true,
      suggested,
      message: `slug 不能超过 ${SLUG_MAX_LENGTH} 个字符，建议使用「${suggested}」`,
    };
  }

  if (cleaned !== raw) {
    return {
      ok: false,
      slug: cleaned,
      changed: true,
      suggested: cleaned,
      message: `slug 包含非法字符或首尾空格/点号，建议使用「${cleaned}」`,
    };
  }

  return { ok: true, slug: cleaned, changed: false };
}

export function isValidYear(value: string): boolean {
  if (!/^\d{4}$/.test(value)) {
    return false;
  }
  const year = Number(value);
  return year >= 1970 && year <= 2999;
}

/* -------------------------------------------------------------------------- */
/* 仓库路径                                                                     */
/* -------------------------------------------------------------------------- */

export function isSafeRepoPath(path: string): boolean {
  if (!path || path.startsWith("/") || path.includes("\\") || path.includes("\0")) {
    return false;
  }
  return path
    .split("/")
    .every((segment) => segment !== "" && segment !== "." && segment !== "..");
}

export function isPathWithin(base: string, path: string): boolean {
  return path === base || path.startsWith(`${base}/`);
}

export function assertContentPath(contentBase: string, path: string): string {
  if (!isSafeRepoPath(path) || !isPathWithin(contentBase, path)) {
    throw new ContentValidationError("文件路径不合法");
  }
  return path;
}

export interface PostPathInfo {
  path: string;
  dir: string;
  year: string;
  slug: string;
  format: PostFormat;
}

export function getPostDir(postPath: string): string {
  const index = postPath.lastIndexOf("/");
  return index > 0 ? postPath.slice(0, index) : postPath;
}

export function buildPostPath(
  contentBase: string,
  year: string,
  slug: string,
  format: PostFormat = "md",
): string {
  if (!isValidYear(year)) {
    throw new ContentValidationError("年份必须是四位数字，例如 2026");
  }
  const validation = validateSlug(slug);
  if (!validation.ok) {
    throw new ContentValidationError(validation.message ?? "slug 不合法");
  }
  const path = `${contentBase}/${year}/${validation.slug}/index.${format}`;
  return assertContentPath(contentBase, path);
}

export function parsePostPath(
  contentBase: string,
  path: string,
): PostPathInfo | null {
  if (!isSafeRepoPath(path)) {
    return null;
  }
  const prefix = `${contentBase}/`;
  if (!path.startsWith(prefix)) {
    return null;
  }

  const segments = path.slice(prefix.length).split("/");
  if (segments.length !== 3) {
    return null;
  }

  const [year, slug, filename] = segments;
  if (!year || !slug || !filename || !isValidYear(year)) {
    return null;
  }

  const match = /^index\.(md|mdx)$/.exec(filename);
  if (!match) {
    return null;
  }

  return {
    path,
    dir: `${prefix}${year}/${slug}`,
    year,
    slug,
    format: match[1] as PostFormat,
  };
}

export function buildAssetPath(postPath: string, filename: string): string {
  if (!isSafeRepoPath(postPath) || !/\/index\.(md|mdx)$/.test(postPath)) {
    throw new ContentValidationError("文章路径不合法");
  }
  if (
    !filename ||
    filename === "." ||
    filename === ".." ||
    filename.includes("/") ||
    filename.includes("\\")
  ) {
    throw new ContentValidationError("图片文件名不合法");
  }
  return `${getPostDir(postPath)}/${filename}`;
}

/* -------------------------------------------------------------------------- */
/* 图片上传                                                                     */
/* -------------------------------------------------------------------------- */

export const assetUploadBodySchema = z.object({
  path: z
    .string({ error: "文章路径必须是字符串" })
    .trim()
    .min(1, "文章路径不能为空"),
  filename: z
    .string({ error: "文件名必须是字符串" })
    .trim()
    .min(1, "文件名不能为空")
    .max(255, "文件名不能超过 255 个字符"),
  contentType: z
    .string({ error: "图片类型必须是字符串" })
    .trim()
    .min(1, "图片类型不能为空"),
  dataBase64: z
    .string({ error: "图片数据必须是字符串" })
    .min(1, "图片数据不能为空"),
});

export type AssetUploadBody = z.infer<typeof assetUploadBodySchema>;

export function normalizeContentType(value: string): string {
  return value.split(";")[0]?.trim().toLowerCase() ?? "";
}

export function getAssetExtension(contentType: string): string | null {
  const normalized = normalizeContentType(contentType);
  if (normalized in ALLOWED_IMAGE_TYPES) {
    return ALLOWED_IMAGE_TYPES[normalized as AllowedImageType];
  }
  return null;
}

export function generateAssetPrefix(): string {
  const random = Math.floor(Math.random() * 0xffffff)
    .toString(36)
    .padStart(4, "0");
  return `${Date.now().toString(36)}${random}`.slice(0, ASSET_PREFIX_MAX_LENGTH);
}

export function sanitizeAssetBaseName(filename: string): string {
  let base = filename.replace(/\\/g, "/");
  base = base.slice(base.lastIndexOf("/") + 1);

  const dot = base.lastIndexOf(".");
  if (dot > 0) {
    base = base.slice(0, dot);
  }

  base = base
    .replace(/[\u0000-\u001f\u007f]/g, "")
    .replace(/[\\/:*?"<>|#%()[\]{}]/g, "")
    .replace(/\s+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^[.-]+|[.-]+$/g, "");

  if (!base) {
    base = "image";
  }

  const chars = Array.from(base);
  if (chars.length > ASSET_BASE_NAME_MAX_LENGTH) {
    base =
      chars
        .slice(0, ASSET_BASE_NAME_MAX_LENGTH)
        .join("")
        .replace(/[.-]+$/g, "") || "image";
  }

  return base;
}

export interface AssetFilenameOptions {
  filename: string;
  contentType: string;
  /** 短 id 前缀，默认由时间戳与随机数生成；测试时可注入固定值 */
  prefix?: string;
}

export function buildAssetFilename({
  filename,
  contentType,
  prefix,
}: AssetFilenameOptions): string {
  const ext = getAssetExtension(contentType);
  if (!ext) {
    throw new ContentValidationError(
      "不支持的图片类型，仅支持 PNG、JPEG、WebP、GIF",
    );
  }

  const rawPrefix = prefix ?? generateAssetPrefix();
  const safePrefix =
    rawPrefix.replace(/[^A-Za-z0-9_-]/g, "").slice(0, ASSET_PREFIX_MAX_LENGTH) ||
    generateAssetPrefix();

  const base = sanitizeAssetBaseName(filename);
  const maxBaseLength =
    ASSET_FILENAME_MAX_LENGTH - safePrefix.length - 1 - 1 - ext.length;
  const chars = Array.from(base);
  const trimmedBase =
    chars.length > maxBaseLength
      ? chars
          .slice(0, Math.max(1, maxBaseLength))
          .join("")
          .replace(/[.-]+$/g, "") || "image"
      : base;

  return `${safePrefix}-${trimmedBase}.${ext}`;
}

function decodeBase64(value: string): Uint8Array {
  const cleaned = value.replace(/\s+/g, "");
  if (
    !cleaned ||
    cleaned.length % 4 !== 0 ||
    !/^[A-Za-z0-9+/]+={0,2}$/.test(cleaned)
  ) {
    throw new ContentValidationError("图片数据不是合法的 Base64");
  }

  let binary: string;
  try {
    binary = atob(cleaned);
  } catch {
    throw new ContentValidationError("图片数据不是合法的 Base64");
  }

  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index);
  }
  return bytes;
}

export interface ValidatedAsset {
  postPath: string;
  postDir: string;
  assetPath: string;
  filename: string;
  contentType: AllowedImageType;
  bytes: Uint8Array;
  size: number;
}

export function parseAssetUploadBody(input: unknown): AssetUploadBody {
  const result = assetUploadBodySchema.safeParse(input);
  if (!result.success) {
    const issues = formatZodIssues(result.error);
    throw new ContentValidationError(
      `上传参数无效：${issues.join("；")}`,
      issues,
    );
  }
  return result.data;
}

export function validateAssetUpload(
  input: unknown,
  contentBase: string,
  options: { prefix?: string } = {},
): ValidatedAsset {
  const body = parseAssetUploadBody(input);
  const postInfo = parsePostPath(contentBase, body.path);
  if (!postInfo) {
    throw new ContentValidationError(
      "文章路径不合法，必须位于内容目录下的 <年份>/<slug>/index.md",
    );
  }

  const contentType = normalizeContentType(body.contentType);
  const ext = getAssetExtension(contentType);
  if (!ext) {
    throw new ContentValidationError(
      "不支持的图片类型，仅支持 PNG、JPEG、WebP、GIF",
    );
  }

  const bytes = decodeBase64(body.dataBase64);
  if (bytes.byteLength === 0) {
    throw new ContentValidationError("图片内容为空");
  }
  if (bytes.byteLength > ASSET_MAX_BYTES) {
    throw new ContentValidationError(
      `图片大小不能超过 ${ASSET_MAX_BYTES / 1024 / 1024} MB`,
    );
  }

  const filename = buildAssetFilename({
    filename: body.filename,
    contentType,
    prefix: options.prefix,
  });
  const assetPath = buildAssetPath(body.path, filename);

  return {
    postPath: body.path,
    postDir: postInfo.dir,
    assetPath,
    filename,
    contentType: contentType as AllowedImageType,
    bytes,
    size: bytes.byteLength,
  };
}

/* -------------------------------------------------------------------------- */
/* 图片引用校验                                                                 */
/* -------------------------------------------------------------------------- */

const MARKDOWN_LINK_PATTERN =
  /!?\[[^\]]*\]\(\s*(<[^>]+>|[^)\s]+)(?:\s+(?:"[^"]*"|'[^']*'|\([^)]*\)))?\s*\)/g;
const HTML_REF_PATTERN = /\b(?:src|href)\s*=\s*["']([^"']+)["']/gi;
const REFERENCE_DEFINITION_PATTERN = /^[ \t]*\[[^\]]+\]:[ \t]*(\S+)/gm;

export function extractLocalReferences(body: string): string[] {
  const found: Array<{ index: number; ref: string }> = [];
  const add = (index: number, value: string) => {
    const cleaned = value.trim().replace(/^<|>$/g, "");
    if (cleaned.startsWith("./")) {
      found.push({ index, ref: cleaned });
    }
  };

  for (const match of body.matchAll(MARKDOWN_LINK_PATTERN)) {
    if (match[1]) add(match.index ?? 0, match[1]);
  }
  for (const match of body.matchAll(HTML_REF_PATTERN)) {
    if (match[1]) add(match.index ?? 0, match[1]);
  }
  for (const match of body.matchAll(REFERENCE_DEFINITION_PATTERN)) {
    if (match[1]) add(match.index ?? 0, match[1]);
  }

  found.sort((a, b) => a.index - b.index);
  return [...new Set(found.map((item) => item.ref))];
}

/**
 * 将 `./文件名` 归一化为同目录文件名；含子目录、路径穿越或非法格式时返回 null。
 */
export function normalizeLocalReference(ref: string): string | null {
  if (!ref.startsWith("./")) {
    return null;
  }

  let value = ref.slice(2);
  const cutIndex = value.search(/[?#]/);
  if (cutIndex >= 0) {
    value = value.slice(0, cutIndex);
  }

  try {
    value = decodeURIComponent(value);
  } catch {
    return null;
  }

  if (
    !value ||
    value === "." ||
    value === ".." ||
    value.includes("/") ||
    value.includes("\\") ||
    /[\u0000-\u001f\u007f]/.test(value)
  ) {
    return null;
  }

  return value;
}

export interface ImageReferenceValidationInput {
  heroImage?: string;
  body: string;
  /** 文章目录下已存在的文件名（不含目录前缀） */
  availableFiles: Iterable<string>;
}

export function validateImageReferences({
  heroImage,
  body,
  availableFiles,
}: ImageReferenceValidationInput): string[] {
  const files = new Set(availableFiles);
  const issues: string[] = [];

  const check = (ref: string, label: string) => {
    const filename = normalizeLocalReference(ref);
    if (!filename) {
      issues.push(`${label}引用不合法：${ref}，仅支持同目录的 ./文件名`);
      return;
    }
    if (!files.has(filename)) {
      issues.push(`${label}引用的文件不存在：${ref}`);
    }
  };

  if (heroImage) {
    check(heroImage, "heroImage ");
  }

  for (const ref of extractLocalReferences(body)) {
    check(ref, "正文");
  }

  return issues;
}

/* -------------------------------------------------------------------------- */
/* 专栏校验                                                                     */
/* -------------------------------------------------------------------------- */

export interface ExistingPostColumnInfo {
  path: string;
  title?: string;
  column?: ColumnReference | null;
}

export interface ColumnValidationInput {
  column?: ColumnReference | null;
  knownColumnSlugs: Iterable<string>;
  existingPosts?: ReadonlyArray<ExistingPostColumnInfo>;
  /** 编辑自身时传入当前文章路径，以排除自身占用的顺序 */
  currentPath?: string;
}

export function validateColumnAssignment({
  column,
  knownColumnSlugs,
  existingPosts = [],
  currentPath,
}: ColumnValidationInput): string[] {
  if (!column) {
    return [];
  }

  const issues: string[] = [];
  const known = new Set(knownColumnSlugs);
  if (!known.has(column.slug)) {
    issues.push(`专栏不存在：${column.slug}`);
  }
  if (!Number.isInteger(column.order) || column.order <= 0) {
    issues.push("专栏顺序必须为正整数");
  }

  const conflict = existingPosts.find(
    (post) =>
      post.path !== currentPath &&
      post.column?.slug === column.slug &&
      post.column.order === column.order,
  );
  if (conflict) {
    const label = conflict.title
      ? `「${conflict.title}」`
      : `「${conflict.path}」`;
    issues.push(`专栏「${column.slug}」的顺序 ${column.order} 已被文章${label}占用`);
  }

  return issues;
}

/* -------------------------------------------------------------------------- */
/* 保存请求体                                                                   */
/* -------------------------------------------------------------------------- */

export const savePostBodySchema = z.object({
  path: z.preprocess(emptyToUndefined, z.string().trim().min(1).optional()),
  slug: z.string({ error: "slug 必须是字符串" }),
  year: z.string({ error: "年份必须是字符串" }),
  frontmatter: z.unknown(),
  body: z.string({ error: "正文必须是字符串" }),
  baseSha: z.preprocess(emptyToUndefined, z.string().trim().min(1).optional()),
});

export type SavePostBody = z.infer<typeof savePostBodySchema>;

export function parseSavePostBody(input: unknown): SavePostBody {
  const result = savePostBodySchema.safeParse(input);
  if (!result.success) {
    const issues = formatZodIssues(result.error);
    throw new ContentValidationError(
      `保存参数无效：${issues.join("；")}`,
      issues,
    );
  }
  return result.data;
}
