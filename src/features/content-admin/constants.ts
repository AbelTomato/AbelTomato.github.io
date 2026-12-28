/** 内容管理接口前缀，挂载在评论后端 `apps/comment-api` 上 */
export const CONTENT_ADMIN_API_PREFIX = "/api/admin/content";

/** 仓库内文章根目录，需与服务端 CONTENT_BASE 默认值保持一致 */
export const CONTENT_BASE_PATH = "src/content/blog";

export const DEFAULT_AUTHOR = "AbelTomato";
export const SLUG_MAX_LENGTH = 80;

export const TITLE_MAX_LENGTH = 200;
export const DESCRIPTION_MAX_LENGTH = 1000;
export const AUTHOR_MAX_LENGTH = 64;
export const TAG_MAX_LENGTH = 50;
export const TAG_MAX_COUNT = 20;
export const CHANGELOG_NOTE_MAX_LENGTH = 500;
export const CHANGELOG_MAX_COUNT = 50;

export const ALLOWED_IMAGE_TYPES = [
  "image/png",
  "image/jpeg",
  "image/webp",
  "image/gif",
] as const;

export type AllowedImageType = (typeof ALLOWED_IMAGE_TYPES)[number];

/** 单张图片上传上限（服务端同样校验 5 MB） */
export const IMAGE_MAX_BYTES = 5 * 1024 * 1024;
/** GIF 不压缩，单独限制 2 MB */
export const GIF_MAX_BYTES = 2 * 1024 * 1024;
/** 压缩目标：尽量压到 1 MB 以内 */
export const IMAGE_TARGET_BYTES = 1 * 1024 * 1024;
/** 压缩后最大边长 */
export const IMAGE_MAX_EDGE = 1600;
/** 压缩质量 */
export const IMAGE_QUALITY = 0.82;
