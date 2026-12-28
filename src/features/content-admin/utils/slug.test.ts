import { describe, expect, it } from "vitest";

import {
  buildPostPath,
  encodePostPathForUrl,
  isValidYear,
  sanitizeSlug,
  suggestSlugFromTitle,
  validateSlug,
} from "./slug";

describe("sanitizeSlug", () => {
  it("去除路径非法字符", () => {
    expect(sanitizeSlug('a/b\\c:d*e?f"g<h>i|j')).toBe("abcdefghij");
  });

  it("去除首尾空白与点号", () => {
    expect(sanitizeSlug("  ..标题..  ")).toBe("标题");
    expect(sanitizeSlug("...")).toBe("");
  });

  it("保留中文、空格、括号与中间的点号", () => {
    expect(sanitizeSlug("3130. 找出所有稳定的二进制数组 II")).toBe(
      "3130. 找出所有稳定的二进制数组 II",
    );
    expect(sanitizeSlug("Codeforces Round 1063 (Div. 2)赛后总结")).toBe(
      "Codeforces Round 1063 (Div. 2)赛后总结",
    );
  });

  it("超过 80 个字符时截断并再次清理首尾", () => {
    const long = "a".repeat(79) + "..bbb";
    const result = sanitizeSlug(long);
    expect(result.length).toBeLessThanOrEqual(80);
    expect(result).toBe("a".repeat(79));
  });
});

describe("validateSlug", () => {
  it("合法 slug 直接通过", () => {
    expect(validateSlug("最大流(Dinic算法)")).toEqual({
      ok: true,
      slug: "最大流(Dinic算法)",
      changed: false,
    });
  });

  it("空值或只含非法字符时返回错误", () => {
    expect(validateSlug("")).toMatchObject({ ok: false, changed: false });
    expect(validateSlug("///")).toMatchObject({ ok: false, changed: false });
  });

  it("包含非法字符或首尾空格/点号时返回建议值", () => {
    expect(validateSlug(" hello/world ")).toMatchObject({
      ok: false,
      slug: "helloworld",
      changed: true,
      suggested: "helloworld",
    });
    expect(validateSlug(" hello/world ").message).toContain("helloworld");
  });

  it("超过 80 个字符时返回截断后的建议值", () => {
    const result = validateSlug("a".repeat(81));
    expect(result.ok).toBe(false);
    expect(result.suggested).toBe("a".repeat(80));
    expect(result.message).toContain("80");
  });
});

describe("suggestSlugFromTitle", () => {
  it("按标题生成默认 slug 并清理非法字符", () => {
    expect(suggestSlugFromTitle(" 如何理解 TCP/IP？ ")).toBe("如何理解 TCPIP？");
    expect(suggestSlugFromTitle("...")).toBe("");
  });

  it("生成的 slug 能通过校验", () => {
    const slug = suggestSlugFromTitle("React 19: 新特性 / 实践");
    expect(validateSlug(slug).ok).toBe(true);
  });
});

describe("isValidYear", () => {
  it("仅接受 1970-2999 的四位年份", () => {
    expect(isValidYear("2026")).toBe(true);
    expect(isValidYear("1970")).toBe(true);
    expect(isValidYear("2999")).toBe(true);
    expect(isValidYear("1969")).toBe(false);
    expect(isValidYear("3000")).toBe(false);
    expect(isValidYear("26")).toBe(false);
    expect(isValidYear("abcd")).toBe(false);
  });
});

describe("buildPostPath", () => {
  it("拼出内容目录下的文章路径", () => {
    expect(buildPostPath("2026", "最大流")).toBe(
      "src/content/blog/2026/最大流/index.md",
    );
  });
});

describe("encodePostPathForUrl", () => {
  it("编码中文、空格与特殊字符但保留路径分隔符", () => {
    const encoded = encodePostPathForUrl(
      "src/content/blog/2026/Codeforces Round 1063 (Div. 2)赛后总结/index.md",
    );
    expect(encoded).toContain("/2026/");
    expect(encoded).toContain("%20");
    expect(encoded).toContain("%E8%B5%9B%E5%90%8E%E6%80%BB%E7%BB%93");
    expect(encoded).not.toContain(" ");
    expect(encoded.split("/")).toHaveLength(6);
  });

  it("对 # 和 ? 进行编码", () => {
    expect(encodePostPathForUrl("a#b?c")).toBe("a%23b%3Fc");
  });
});
