import {
  AUTHOR_MAX_LENGTH,
  CHANGELOG_MAX_COUNT,
  CHANGELOG_NOTE_MAX_LENGTH,
  DEFAULT_AUTHOR,
  DESCRIPTION_MAX_LENGTH,
  TAG_MAX_COUNT,
  TAG_MAX_LENGTH,
  TITLE_MAX_LENGTH,
} from "../constants";
import type {
  ChangelogEntry,
  ContentColumn,
  PostFrontmatter,
  PostFrontmatterInput,
} from "../types";

/* -------------------------------------------------------------------------- */
/* 日期                                                                        */
/* -------------------------------------------------------------------------- */

const DATE_ONLY_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;
const ISO_DATETIME_PATTERN =
  /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2})(?:\.\d{1,3})?)?(Z|[+-]\d{2}:\d{2})$/;

const SHANGHAI_OFFSET_MS = 8 * 60 * 60 * 1000;

function pad2(value: number) {
  return String(value).padStart(2, "0");
}

/** 输出当前上海时间 `YYYY-MM-DDTHH:mm:ss+08:00`，与后端新建文章默认值一致 */
export function formatShanghaiDateTime(input: Date | number = new Date()): string {
  const date = input instanceof Date ? input : new Date(input);
  if (Number.isNaN(date.getTime())) {
    throw new Error("无效的日期");
  }
  const shanghai = new Date(date.getTime() + SHANGHAI_OFFSET_MS);
  const year = shanghai.getUTCFullYear();
  const month = pad2(shanghai.getUTCMonth() + 1);
  const day = pad2(shanghai.getUTCDate());
  const hours = pad2(shanghai.getUTCHours());
  const minutes = pad2(shanghai.getUTCMinutes());
  const seconds = pad2(shanghai.getUTCSeconds());
  return `${year}-${month}-${day}T${hours}:${minutes}:${seconds}+08:00`;
}

export function getShanghaiYear(input: Date | number = new Date()): string {
  const date = input instanceof Date ? input : new Date(input);
  return String(new Date(date.getTime() + SHANGHAI_OFFSET_MS).getUTCFullYear());
}

function isValidCalendarDate(year: number, month: number, day: number) {
  const date = new Date(Date.UTC(year, month - 1, day));
  return (
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day
  );
}

/** 与 `content.config.ts` / 后端 `isValidBlogDate` 保持一致 */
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

/** 把 frontmatter 日期转成 `<input type="datetime-local">` 可用的值 */
export function toDateTimeLocalValue(value: string): string {
  const source = value.trim();
  if (!source) {
    return "";
  }
  const dateOnly = DATE_ONLY_PATTERN.exec(source);
  if (dateOnly) {
    return `${source}T00:00`;
  }
  const iso = /^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})/.exec(source);
  if (iso) {
    return `${iso[1]}T${iso[2]}`;
  }
  return source;
}

/** 把 `<input type="datetime-local">` 的值转回带 +08:00 时区的 frontmatter 日期 */
export function fromDateTimeLocalValue(value: string): string {
  const source = value.trim();
  if (!source) {
    return "";
  }
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(source)) {
    return `${source}:00+08:00`;
  }
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}$/.test(source)) {
    return `${source}+08:00`;
  }
  return source;
}

/** 提取 `<input type="date">` 可用的日期部分 */
export function toDateInputValue(value: string): string {
  const source = value.trim();
  if (!source) {
    return "";
  }
  const match = /^(\d{4}-\d{2}-\d{2})/.exec(source);
  return match ? match[1] : source;
}

/** 从发布时间中取年份，无法解析时退回当前上海年份 */
export function getYearFromPubDate(pubDate: string, now: Date | number = new Date()): string {
  const match = /^(\d{4})-\d{2}-\d{2}/.exec(pubDate.trim());
  if (match && Number(match[1]) >= 1970 && Number(match[1]) <= 2999) {
    return match[1];
  }
  return getShanghaiYear(now);
}

/* -------------------------------------------------------------------------- */
/* 表单值                                                                      */
/* -------------------------------------------------------------------------- */

/**
 * 编辑器表单值：
 * - `pubDate` 使用 datetime-local 格式 `YYYY-MM-DDTHH:mm`（按上海时间填写）
 * - `updatedDate` 与 `changelog[].date` 使用 date input 格式 `YYYY-MM-DD`
 */
export interface PostFormValues {
  title: string;
  description: string;
  pubDate: string;
  updatedDate: string;
  tagsInput: string;
  columnSlug: string;
  columnOrder: string;
  heroImage: string;
  draft: boolean;
  comments: boolean;
  author: string;
  changelog: ChangelogEntry[];
}

export function createEmptyFormValues(
  options: { now?: Date | number; draft?: boolean } = {},
): PostFormValues {
  const now = options.now ?? new Date();
  return {
    title: "",
    description: "",
    pubDate: toDateTimeLocalValue(formatShanghaiDateTime(now)),
    updatedDate: "",
    tagsInput: "",
    columnSlug: "",
    columnOrder: "",
    heroImage: "",
    draft: options.draft ?? true,
    comments: true,
    author: DEFAULT_AUTHOR,
    changelog: [],
  };
}

export function postToFormValues(frontmatter: PostFrontmatter): PostFormValues {
  return {
    title: frontmatter.title,
    description: frontmatter.description,
    pubDate: toDateTimeLocalValue(frontmatter.pubDate),
    updatedDate: toDateInputValue(frontmatter.updatedDate ?? ""),
    tagsInput: formatTags(frontmatter.tags),
    columnSlug: frontmatter.column?.slug ?? "",
    columnOrder: frontmatter.column ? String(frontmatter.column.order) : "",
    heroImage: frontmatter.heroImage ?? "",
    draft: frontmatter.draft,
    comments: frontmatter.comments,
    author: frontmatter.author,
    changelog: (frontmatter.changelog ?? []).map((entry) => ({
      date: toDateInputValue(entry.date),
      note: entry.note,
    })),
  };
}

export function formValuesToFrontmatter(values: PostFormValues): PostFrontmatterInput {
  const title = values.title.trim();
  const description = values.description.trim();
  const pubDate = fromDateTimeLocalValue(values.pubDate);
  const updatedDate = values.updatedDate.trim();
  const heroImage = values.heroImage.trim();
  const author = values.author.trim() || DEFAULT_AUTHOR;
  const tags = parseTags(values.tagsInput);
  const columnSlug = values.columnSlug.trim();
  const changelog = values.changelog
    .map((entry) => ({ date: entry.date.trim(), note: entry.note.trim() }))
    .filter((entry) => entry.date !== "" || entry.note !== "");

  const frontmatter: PostFrontmatterInput = {
    title,
    description,
    pubDate,
    draft: values.draft,
    comments: values.comments,
    author,
  };

  if (updatedDate) {
    frontmatter.updatedDate = updatedDate;
  }
  if (heroImage) {
    frontmatter.heroImage = heroImage;
  }
  if (tags.length > 0) {
    frontmatter.tags = tags;
  }
  if (columnSlug) {
    const order = parseColumnOrder(values.columnOrder);
    frontmatter.column = {
      slug: columnSlug,
      order: order !== undefined && Number.isFinite(order) ? order : 0,
    };
  }
  if (changelog.length > 0) {
    frontmatter.changelog = changelog;
  }

  return frontmatter;
}

/* -------------------------------------------------------------------------- */
/* 标签与专栏                                                                  */
/* -------------------------------------------------------------------------- */

/** 支持英文逗号、中文逗号与换行分隔，去空并保持顺序去重 */
export function parseTags(input: string): string[] {
  const seen = new Set<string>();
  const tags: string[] = [];
  for (const part of input.split(/[,，\n\r]+/)) {
    const tag = part.trim();
    if (!tag || seen.has(tag)) {
      continue;
    }
    seen.add(tag);
    tags.push(tag);
  }
  return tags;
}

export function formatTags(tags?: string[]): string {
  return (tags ?? []).join(", ");
}

/** 空字符串返回 undefined；非纯数字返回 NaN，便于校验时给出明确提示 */
export function parseColumnOrder(input: string): number | undefined {
  const trimmed = input.trim();
  if (!trimmed) {
    return undefined;
  }
  if (!/^\d+$/.test(trimmed)) {
    return Number.NaN;
  }
  return Number(trimmed);
}

/* -------------------------------------------------------------------------- */
/* 前端轻量校验                                                                */
/* -------------------------------------------------------------------------- */

export interface ValidateFrontmatterOptions {
  /** 可选专栏列表；传入时校验专栏 slug 是否存在 */
  columns?: ReadonlyArray<Pick<ContentColumn, "slug">>;
}

/** 保存前的轻量校验，最终以服务端校验为准 */
export function validateFrontmatterForm(
  values: PostFormValues,
  options: ValidateFrontmatterOptions = {},
): string[] {
  const issues: string[] = [];

  const title = values.title.trim();
  if (!title) {
    issues.push("标题不能为空");
  } else if (title.length > TITLE_MAX_LENGTH) {
    issues.push(`标题不能超过 ${TITLE_MAX_LENGTH} 个字符`);
  }

  const description = values.description.trim();
  if (!description) {
    issues.push("摘要不能为空");
  } else if (description.length > DESCRIPTION_MAX_LENGTH) {
    issues.push(`摘要不能超过 ${DESCRIPTION_MAX_LENGTH} 个字符`);
  }

  const pubDate = fromDateTimeLocalValue(values.pubDate);
  if (!pubDate) {
    issues.push("发布时间不能为空");
  } else if (!isValidBlogDate(pubDate)) {
    issues.push("发布时间格式无效，请使用 YYYY-MM-DD 或 YYYY-MM-DDTHH:mm:ss+08:00");
  }

  const updatedDate = values.updatedDate.trim();
  if (updatedDate && !isValidBlogDate(updatedDate)) {
    issues.push("更新时间格式无效，请使用 YYYY-MM-DD 或 YYYY-MM-DDTHH:mm:ss+08:00");
  }

  const tags = parseTags(values.tagsInput);
  if (tags.length > TAG_MAX_COUNT) {
    issues.push(`标签数量不能超过 ${TAG_MAX_COUNT} 个`);
  }
  for (const tag of tags) {
    if (tag.length > TAG_MAX_LENGTH) {
      issues.push(`标签「${tag}」不能超过 ${TAG_MAX_LENGTH} 个字符`);
    }
  }

  const columnSlug = values.columnSlug.trim();
  if (columnSlug) {
    if (options.columns && !options.columns.some((column) => column.slug === columnSlug)) {
      issues.push(`专栏不存在：${columnSlug}`);
    }
    const order = parseColumnOrder(values.columnOrder);
    if (order === undefined || !Number.isInteger(order) || order <= 0) {
      issues.push("专栏顺序必须为正整数");
    }
  }

  const heroImage = values.heroImage.trim();
  if (heroImage) {
    const filename = heroImage.startsWith("./") ? heroImage.slice(2) : "";
    if (!filename || filename.includes("/") || filename.includes("\\")) {
      issues.push("heroImage 必须使用 ./文件名 格式，且只能引用文章同目录图片");
    }
  }

  const author = values.author.trim();
  if (!author) {
    issues.push("作者不能为空");
  } else if (author.length > AUTHOR_MAX_LENGTH) {
    issues.push(`作者不能超过 ${AUTHOR_MAX_LENGTH} 个字符`);
  }

  const changelog = values.changelog.filter(
    (entry) => entry.date.trim() !== "" || entry.note.trim() !== "",
  );
  if (changelog.length > CHANGELOG_MAX_COUNT) {
    issues.push(`更新记录不能超过 ${CHANGELOG_MAX_COUNT} 条`);
  }
  for (const entry of changelog) {
    const date = entry.date.trim();
    const note = entry.note.trim();
    if (!date) {
      issues.push("更新记录的日期不能为空");
    } else if (!isValidBlogDate(date)) {
      issues.push(`更新记录日期格式无效：${date}`);
    }
    if (!note) {
      issues.push("更新记录的说明不能为空");
    } else if (note.length > CHANGELOG_NOTE_MAX_LENGTH) {
      issues.push(`更新说明不能超过 ${CHANGELOG_NOTE_MAX_LENGTH} 个字符`);
    }
  }

  return issues;
}
