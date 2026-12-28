import { CONTENT_BASE_PATH, SLUG_MAX_LENGTH } from "../constants";

/**
 * 与后端 `apps/comment-api/src/validation/contentSchemas.ts` 保持一致：
 * 去除路径非法字符、首尾空白与点号，超过上限时截断后再次清理。
 */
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

/** 新建文章时按标题生成默认 slug：只清理非法字符与首尾空白/点号，保留中文与空格等既有命名习惯 */
export function suggestSlugFromTitle(title: string): string {
  return sanitizeSlug(title);
}

export function isValidYear(value: string): boolean {
  if (!/^\d{4}$/.test(value)) {
    return false;
  }
  const year = Number(value);
  return year >= 1970 && year <= 2999;
}

export function buildPostPath(year: string, slug: string): string {
  return `${CONTENT_BASE_PATH}/${year}/${slug}/index.md`;
}

/** 把文章路径编码成可放入 URL 的形式；保留 `/` 分隔与 `&`、`,` 等 Hono 会按原样解码的字符 */
export function encodePostPathForUrl(path: string): string {
  return encodeURI(path).replace(/#/g, "%23").replace(/\?/g, "%3F");
}
