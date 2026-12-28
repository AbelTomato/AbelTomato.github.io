import { describe, expect, it } from "vitest";

import type { PostFrontmatter } from "../types";
import {
  createEmptyFormValues,
  formatShanghaiDateTime,
  formatTags,
  formValuesToFrontmatter,
  fromDateTimeLocalValue,
  getShanghaiYear,
  getYearFromPubDate,
  isValidBlogDate,
  parseColumnOrder,
  parseTags,
  postToFormValues,
  toDateInputValue,
  toDateTimeLocalValue,
  validateFrontmatterForm,
} from "./frontmatter";

const FIXED_TIME = new Date("2026-12-28T04:05:06.000Z"); // 上海时间 12:05:06

function createFormValues(overrides: Partial<ReturnType<typeof createEmptyFormValues>> = {}) {
  return {
    ...createEmptyFormValues({ now: FIXED_TIME }),
    title: "测试文章",
    description: "这是一段摘要",
    tagsInput: "前端, TypeScript，前端\nAstro",
    ...overrides,
  };
}

describe("日期工具", () => {
  it("按上海时间格式化发布时间", () => {
    expect(formatShanghaiDateTime(FIXED_TIME)).toBe("2026-12-28T12:05:06+08:00");
    expect(getShanghaiYear(FIXED_TIME)).toBe("2026");
  });

  it("跨日时按上海时区取日期", () => {
    // UTC 2026-12-31 17:00 对应上海 2027-01-01 01:00
    const time = new Date("2026-12-31T17:00:00.000Z");
    expect(formatShanghaiDateTime(time)).toBe("2027-01-01T01:00:00+08:00");
    expect(getShanghaiYear(time)).toBe("2027");
  });

  it("datetime-local 与 frontmatter 日期互转", () => {
    expect(toDateTimeLocalValue("2026-12-28T12:05:06+08:00")).toBe("2026-12-28T12:05");
    expect(toDateTimeLocalValue("2026-12-28")).toBe("2026-12-28T00:00");
    expect(toDateTimeLocalValue("")).toBe("");

    expect(fromDateTimeLocalValue("2026-12-28T12:05")).toBe(
      "2026-12-28T12:05:00+08:00",
    );
    expect(fromDateTimeLocalValue("2026-12-28T12:05:06")).toBe(
      "2026-12-28T12:05:06+08:00",
    );
    expect(fromDateTimeLocalValue("2026-12-28T12:05:06+08:00")).toBe(
      "2026-12-28T12:05:06+08:00",
    );
    expect(fromDateTimeLocalValue("2026-12-28")).toBe("2026-12-28");
    expect(fromDateTimeLocalValue("  ")).toBe("");
  });

  it("提取日期输入框可用的日期部分", () => {
    expect(toDateInputValue("2026-12-28T12:05:06+08:00")).toBe("2026-12-28");
    expect(toDateInputValue("2026-12-28")).toBe("2026-12-28");
    expect(toDateInputValue("")).toBe("");
  });

  it("从发布时间取年份，解析失败时退回当前上海年份", () => {
    expect(getYearFromPubDate("2025-01-01T00:00:00+08:00", FIXED_TIME)).toBe("2025");
    expect(getYearFromPubDate("", FIXED_TIME)).toBe("2026");
    expect(getYearFromPubDate("not-a-date", FIXED_TIME)).toBe("2026");
  });

  it("isValidBlogDate 与后端规则一致", () => {
    expect(isValidBlogDate("2026-12-28")).toBe(true);
    expect(isValidBlogDate("2026-12-28T12:05:06+08:00")).toBe(true);
    expect(isValidBlogDate("2026-12-28T12:05+08:00")).toBe(true);
    expect(isValidBlogDate("2026-12-28T12:05:06Z")).toBe(true);
    expect(isValidBlogDate("2026-02-30")).toBe(false);
    expect(isValidBlogDate("2026/12/28")).toBe(false);
    expect(isValidBlogDate("2026-12-28T25:00:00+08:00")).toBe(false);
    expect(isValidBlogDate("")).toBe(false);
  });
});

describe("表单值转换", () => {
  it("新建默认值使用当前上海时间且默认为草稿", () => {
    const values = createEmptyFormValues({ now: FIXED_TIME });
    expect(values.pubDate).toBe("2026-12-28T12:05");
    expect(values.draft).toBe(true);
    expect(values.comments).toBe(true);
    expect(values.author).toBe("AbelTomato");
    expect(values.tagsInput).toBe("");
    expect(values.changelog).toEqual([]);
  });

  it("已有文章回填为表单值", () => {
    const frontmatter: PostFrontmatter = {
      title: "标题",
      description: "摘要",
      pubDate: "2026-01-02T03:04:05+08:00",
      updatedDate: "2026-02-03",
      heroImage: "./hero.webp",
      tags: ["前端", "Astro"],
      column: { slug: "frontend", order: 2 },
      draft: false,
      author: "AbelTomato",
      comments: false,
      changelog: [{ date: "2026-02-03", note: "补充示例" }],
    };

    expect(postToFormValues(frontmatter)).toEqual({
      title: "标题",
      description: "摘要",
      pubDate: "2026-01-02T03:04",
      updatedDate: "2026-02-03",
      tagsInput: "前端, Astro",
      columnSlug: "frontend",
      columnOrder: "2",
      heroImage: "./hero.webp",
      draft: false,
      comments: false,
      author: "AbelTomato",
      changelog: [{ date: "2026-02-03", note: "补充示例" }],
    });
  });

  it("表单值转 frontmatter 时省略空的可选字段", () => {
    const frontmatter = formValuesToFrontmatter(createFormValues());

    expect(frontmatter).toEqual({
      title: "测试文章",
      description: "这是一段摘要",
      pubDate: "2026-12-28T12:05:00+08:00",
      draft: true,
      comments: true,
      author: "AbelTomato",
      tags: ["前端", "TypeScript", "Astro"],
    });
    expect(frontmatter).not.toHaveProperty("updatedDate");
    expect(frontmatter).not.toHaveProperty("heroImage");
    expect(frontmatter).not.toHaveProperty("column");
    expect(frontmatter).not.toHaveProperty("changelog");
  });

  it("表单值转 frontmatter 时带上专栏、hero、更新时间与更新记录", () => {
    const frontmatter = formValuesToFrontmatter(
      createFormValues({
        updatedDate: "2026-12-29",
        columnSlug: "max-flow",
        columnOrder: "3",
        heroImage: "./cover.webp",
        draft: false,
        comments: false,
        author: "  ",
        changelog: [
          { date: "2026-12-29", note: " 更新说明 " },
          { date: "", note: "" },
        ],
      }),
    );

    expect(frontmatter).toMatchObject({
      updatedDate: "2026-12-29",
      column: { slug: "max-flow", order: 3 },
      heroImage: "./cover.webp",
      draft: false,
      comments: false,
      author: "AbelTomato",
      changelog: [{ date: "2026-12-29", note: "更新说明" }],
    });
  });

  it("表单值转 frontmatter 再回填保持一致", () => {
    const values = createFormValues({
      updatedDate: "2026-12-29",
      columnSlug: "frontend",
      columnOrder: "1",
      heroImage: "./a.png",
      changelog: [{ date: "2026-12-29", note: "记录" }],
    });
    const frontmatter = formValuesToFrontmatter(values);
    const roundTrip = postToFormValues({
      ...frontmatter,
      draft: frontmatter.draft ?? false,
      author: frontmatter.author ?? "AbelTomato",
      comments: frontmatter.comments ?? true,
    });

    expect(roundTrip).toEqual({
      ...values,
      tagsInput: "前端, TypeScript, Astro",
    });
  });

  it("专栏顺序为空或非法时回退为 0，交由校验拦截", () => {
    expect(
      formValuesToFrontmatter(createFormValues({ columnSlug: "frontend", columnOrder: "" }))
        .column,
    ).toEqual({ slug: "frontend", order: 0 });
    expect(
      formValuesToFrontmatter(createFormValues({ columnSlug: "frontend", columnOrder: "abc" }))
        .column,
    ).toEqual({ slug: "frontend", order: 0 });
  });
});

describe("标签与专栏解析", () => {
  it("支持英文逗号、中文逗号与换行分隔并去重", () => {
    expect(parseTags(" 前端, TypeScript，前端\nAstro ,, ")).toEqual([
      "前端",
      "TypeScript",
      "Astro",
    ]);
    expect(parseTags("")).toEqual([]);
  });

  it("格式化标签", () => {
    expect(formatTags(["a", "b"])).toBe("a, b");
    expect(formatTags()).toBe("");
  });

  it("解析专栏顺序", () => {
    expect(parseColumnOrder("3")).toBe(3);
    expect(parseColumnOrder(" 12 ")).toBe(12);
    expect(parseColumnOrder("")).toBeUndefined();
    expect(Number.isNaN(parseColumnOrder("abc"))).toBe(true);
    expect(Number.isNaN(parseColumnOrder("-1"))).toBe(true);
    expect(Number.isNaN(parseColumnOrder("1.5"))).toBe(true);
  });
});

describe("validateFrontmatterForm", () => {
  it("完整表单没有错误", () => {
    expect(
      validateFrontmatterForm(createFormValues(), {
        columns: [{ slug: "frontend" }],
      }),
    ).toEqual([]);
  });

  it("检查必填项与长度限制", () => {
    const issues = validateFrontmatterForm(
      createFormValues({
        title: " ",
        description: "",
        pubDate: "",
        author: "",
      }),
    );
    expect(issues).toContain("标题不能为空");
    expect(issues).toContain("摘要不能为空");
    expect(issues).toContain("发布时间不能为空");
    expect(issues).toContain("作者不能为空");

    const longIssues = validateFrontmatterForm(
      createFormValues({
        title: "a".repeat(201),
        description: "b".repeat(1001),
        author: "c".repeat(65),
      }),
    );
    expect(longIssues.some((issue) => issue.includes("标题不能超过 200"))).toBe(true);
    expect(longIssues.some((issue) => issue.includes("摘要不能超过 1000"))).toBe(true);
    expect(longIssues.some((issue) => issue.includes("作者不能超过 64"))).toBe(true);
  });

  it("检查日期格式", () => {
    const issues = validateFrontmatterForm(
      createFormValues({
        pubDate: "2026-02-30T10:00",
        updatedDate: "2026/12/28",
      }),
    );
    expect(issues.some((issue) => issue.includes("发布时间格式无效"))).toBe(true);
    expect(issues.some((issue) => issue.includes("更新时间格式无效"))).toBe(true);
  });

  it("检查标签数量与长度", () => {
    const tags = Array.from({ length: 21 }, (_, index) => `tag-${index}`).join(",");
    const issues = validateFrontmatterForm(
      createFormValues({ tagsInput: `${tags},${"x".repeat(51)}` }),
    );
    expect(issues.some((issue) => issue.includes("标签数量不能超过 20"))).toBe(true);
    expect(issues.some((issue) => issue.includes("不能超过 50 个字符"))).toBe(true);
  });

  it("检查专栏存在性与顺序", () => {
    const issues = validateFrontmatterForm(
      createFormValues({ columnSlug: "missing", columnOrder: "0" }),
      { columns: [{ slug: "frontend" }] },
    );
    expect(issues).toContain("专栏不存在：missing");
    expect(issues).toContain("专栏顺序必须为正整数");

    const invalidOrder = validateFrontmatterForm(
      createFormValues({ columnSlug: "frontend", columnOrder: "abc" }),
      { columns: [{ slug: "frontend" }] },
    );
    expect(invalidOrder).toContain("专栏顺序必须为正整数");
  });

  it("检查 heroImage 格式", () => {
    expect(
      validateFrontmatterForm(createFormValues({ heroImage: "hero.webp" })),
    ).toContain("heroImage 必须使用 ./文件名 格式，且只能引用文章同目录图片");
    expect(
      validateFrontmatterForm(createFormValues({ heroImage: "./sub/hero.webp" })),
    ).toContain("heroImage 必须使用 ./文件名 格式，且只能引用文章同目录图片");
    expect(validateFrontmatterForm(createFormValues({ heroImage: "./hero.webp" }))).toEqual([]);
  });

  it("检查更新记录", () => {
    const issues = validateFrontmatterForm(
      createFormValues({
        changelog: [
          { date: "", note: "缺少日期" },
          { date: "2026-02-30", note: "" },
          { date: "2026-12-29", note: "a".repeat(501) },
        ],
      }),
    );
    expect(issues).toContain("更新记录的日期不能为空");
    expect(issues.some((issue) => issue.includes("更新记录日期格式无效"))).toBe(true);
    expect(issues).toContain("更新记录的说明不能为空");
    expect(issues.some((issue) => issue.includes("更新说明不能超过 500"))).toBe(true);
  });
});
