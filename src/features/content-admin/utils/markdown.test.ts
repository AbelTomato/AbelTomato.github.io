import { describe, expect, it } from "vitest";

import {
  insertCodeBlock,
  insertImage,
  insertLink,
  insertMathBlock,
  insertMermaidBlock,
  insertTable,
  setHeading,
  wrapSelection,
} from "./markdown";

describe("wrapSelection", () => {
  it("包裹选中的文本并保持内容选中", () => {
    const result = wrapSelection("hello world", { start: 6, end: 11 }, "**", "**");
    expect(result.value).toBe("hello **world**");
    expect(result.selection).toEqual({ start: 8, end: 13 });
  });

  it("没有选区时插入占位文本并选中占位文本", () => {
    const result = wrapSelection("hello world", { start: 5, end: 5 }, "`", "`", "code");
    expect(result.value).toBe("hello`code` world");
    expect(result.selection).toEqual({ start: 6, end: 10 });
  });

  it("越界的选区会被收敛到文本范围内", () => {
    const result = wrapSelection("abc", { start: -5, end: 99 }, "*", "*");
    expect(result.value).toBe("*abc*");
    expect(result.selection).toEqual({ start: 1, end: 4 });
  });
});

describe("insertLink", () => {
  it("选中文本作为链接文字并选中 URL", () => {
    const result = insertLink("see docs", { start: 4, end: 8 });
    expect(result.value).toBe("see [docs](https://)");
    expect(result.selection).toEqual({ start: 11, end: 19 });
  });

  it("没有选区时使用占位文字并选中 URL", () => {
    const result = insertLink("", { start: 0, end: 0 }, { url: "https://example.com" });
    expect(result.value).toBe("[链接文字](https://example.com)");
    expect(result.selection).toEqual({ start: 7, end: 26 });
  });
});

describe("setHeading", () => {
  it("给当前行添加标题前缀", () => {
    const result = setHeading("hello\nworld", { start: 0, end: 0 }, 2);
    expect(result.value).toBe("## hello\nworld");
    expect(result.selection).toEqual({ start: 0, end: 8 });
  });

  it("替换已有标题级别", () => {
    const result = setHeading("# Title", { start: 3, end: 3 }, 3);
    expect(result.value).toBe("### Title");
    expect(result.selection).toEqual({ start: 0, end: 9 });
  });

  it("对跨多行选区逐行设置标题", () => {
    const result = setHeading("a\nb\nc", { start: 0, end: 5 }, 1);
    expect(result.value).toBe("# a\n# b\n# c");
    expect(result.selection).toEqual({ start: 0, end: 11 });
  });
});

describe("insertCodeBlock", () => {
  it("在空文档插入代码块并选中占位内容", () => {
    const result = insertCodeBlock("", { start: 0, end: 0 }, "ts");
    expect(result.value).toBe("```ts\n在这里输入代码\n```");
    expect(result.selection).toEqual({ start: 6, end: 13 });
  });

  it("插入代码块时自动与前后文保留空行", () => {
    const result = insertCodeBlock("前文", { start: 2, end: 2 });
    expect(result.value).toBe("前文\n\n```\n在这里输入代码\n```");
    expect(result.selection).toEqual({ start: 8, end: 15 });
  });

  it("选中文本时用代码块包裹", () => {
    const result = insertCodeBlock("const a = 1;", { start: 0, end: 12 }, "js");
    expect(result.value).toBe("```js\nconst a = 1;\n```");
    expect(result.selection).toEqual({ start: 6, end: 18 });
  });

  it("在中间插入时前后都保留空行", () => {
    const result = insertCodeBlock("before after", { start: 6, end: 6 });
    expect(result.value).toBe("before\n\n```\n在这里输入代码\n```\n\n after");
    expect(result.selection).toEqual({ start: 12, end: 19 });
  });
});

describe("insertMathBlock 与 insertMermaidBlock", () => {
  it("插入公式块", () => {
    const result = insertMathBlock("", { start: 0, end: 0 });
    expect(result.value).toBe("$$\n在这里输入公式\n$$");
    expect(result.selection).toEqual({ start: 3, end: 10 });
  });

  it("选中内容放入公式块", () => {
    const result = insertMathBlock("E = mc^2", { start: 0, end: 8 });
    expect(result.value).toBe("$$\nE = mc^2\n$$");
    expect(result.selection).toEqual({ start: 3, end: 11 });
  });

  it("插入 mermaid 块并选中模板内容", () => {
    const result = insertMermaidBlock("", { start: 0, end: 0 });
    expect(result.value).toBe("```mermaid\ngraph TD\n  A --> B\n```");
    expect(result.selection).toEqual({ start: 11, end: 29 });
  });
});

describe("insertTable", () => {
  it("插入表格并选中第一个表头单元格", () => {
    const result = insertTable("", { start: 0, end: 0 });
    expect(result.value).toBe("| 列 1 | 列 2 |\n| --- | --- |\n| 内容 | 内容 |");
    expect(result.selection).toEqual({ start: 2, end: 6 });
  });

  it("在已有内容后插入时保留空行", () => {
    const result = insertTable("intro", { start: 5, end: 5 });
    expect(result.value.startsWith("intro\n\n| 列 1 | 列 2 |")).toBe(true);
    expect(result.selection).toEqual({ start: 9, end: 13 });
  });
});

describe("insertImage", () => {
  it("在光标处插入空 alt 的图片引用", () => {
    const result = insertImage("hello", { start: 5, end: 5 }, "./a.png");
    expect(result.value).toBe("hello![](./a.png)");
    expect(result.selection).toEqual({ start: 17, end: 17 });
  });

  it("选中文字时默认作为 alt 文本", () => {
    const result = insertImage("hello", { start: 0, end: 5 }, "./a.png");
    expect(result.value).toBe("![hello](./a.png)");
    expect(result.selection).toEqual({ start: 17, end: 17 });
  });

  it("显式传入 alt 时优先使用", () => {
    const result = insertImage("hello", { start: 0, end: 5 }, "./a.png", "封面");
    expect(result.value).toBe("![封面](./a.png)");
  });
});
