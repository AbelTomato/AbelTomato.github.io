import { describe, expect, it } from "vitest";

import {
  renderMarkdownPreview,
  resolvePreviewImage,
  slugifyHeading,
} from "./preview";

describe("slugifyHeading", () => {
  it("保留中文与字母数字并转为连字符形式", () => {
    expect(slugifyHeading("Hello, World! 你好")).toBe("hello-world-你好");
  });

  it("合并连续空白和连字符并去掉首尾连字符", () => {
    expect(slugifyHeading("  --A  B__C-- ")).toBe("a-b-c");
  });
});

describe("resolvePreviewImage", () => {
  const lookup = new Map([
    ["cover.png", "https://raw.githubusercontent.com/a/b/main/cover.png"],
    ["中文 封面.webp", "data:image/webp;base64,AAAA"],
  ]);

  it("匹配 ./ 相对引用并允许不带前缀的键", () => {
    expect(resolvePreviewImage("./cover.png", lookup)).toBe(
      "https://raw.githubusercontent.com/a/b/main/cover.png",
    );
    expect(resolvePreviewImage("cover.png", lookup)).toBe(
      "https://raw.githubusercontent.com/a/b/main/cover.png",
    );
  });

  it("支持 URL 编码后的中文文件名", () => {
    expect(resolvePreviewImage("./%E4%B8%AD%E6%96%87%20%E5%B0%81%E9%9D%A2.webp", lookup)).toBe(
      "data:image/webp;base64,AAAA",
    );
  });

  it("原样保留远程图片与安全的 data 图片", () => {
    expect(resolvePreviewImage("https://example.com/a.png", lookup)).toBe(
      "https://example.com/a.png",
    );
    expect(resolvePreviewImage("//cdn.example.com/a.png", lookup)).toBe(
      "//cdn.example.com/a.png",
    );
    expect(resolvePreviewImage("data:image/png;base64,BBBB", lookup)).toBe(
      "data:image/png;base64,BBBB",
    );
  });

  it("未命中或危险协议返回 null", () => {
    expect(resolvePreviewImage("./missing.png", lookup)).toBeNull();
    expect(resolvePreviewImage("javascript:alert(1)", lookup)).toBeNull();
    expect(resolvePreviewImage("data:text/html;base64,BBBB", lookup)).toBeNull();
    expect(resolvePreviewImage("", lookup)).toBeNull();
  });
});

describe("renderMarkdownPreview", () => {
  it("空白正文返回空结果", () => {
    expect(renderMarkdownPreview("  \n ")).toEqual({ html: "", hasMermaid: false });
  });

  it("渲染基础 Markdown 并为标题生成 id", () => {
    const { html } = renderMarkdownPreview(
      "# Hello World\n\n## 你好，世界\n\n段落 **加粗** 与 `代码`。\n\n## Hello World\n",
    );
    expect(html).toContain('<h1 id="hello-world">Hello World</h1>');
    expect(html).toContain('<h2 id="你好世界">你好，世界</h2>');
    expect(html).toContain('<h2 id="hello-world-1">Hello World</h2>');
    expect(html).toContain("<strong>加粗</strong>");
    expect(html).toContain("<code>代码</code>");
  });

  it("支持 GFM 表格与任务列表", () => {
    const { html } = renderMarkdownPreview(
      "| 列 A | 列 B |\n| --- | --- |\n| 1 | 2 |\n\n- [x] 完成\n- [ ] 待办\n",
    );
    expect(html).toContain("<table>");
    expect(html).toContain("<th>列 A</th>");
    expect(html).toContain("<td>1</td>");
    expect(html).toContain('type="checkbox"');
    expect(html).toContain("checked");
  });

  it("渲染行内公式与块级公式", () => {
    const { html } = renderMarkdownPreview(
      "质能方程 $E = mc^2$。\n\n$$\n\\frac{a}{b}\n$$\n",
    );
    expect(html).toContain('class="katex"');
    expect(html).toContain("katex-display");
  });

  it("复用站点代码块结构（语言徽标、行号、复制与收起按钮）", () => {
    const { html } = renderMarkdownPreview(
      "```ts\nconst answer = 42;\nconsole.log(answer);\n```\n",
    );
    expect(html).toContain('class="code-block"');
    expect(html).toContain("TypeScript");
    expect(html).toContain("code-block__line-numbers");
    expect(html).toContain("code-block__copy");
    expect(html).toContain("code-block__toggle");
    expect(html).toContain("const answer = 42;");
  });

  it("把 mermaid 代码块转换为占位容器并标记 hasMermaid", () => {
    const { html, hasMermaid } = renderMarkdownPreview(
      "```mermaid\ngraph TD\n  A --> B\n```\n",
    );
    expect(hasMermaid).toBe(true);
    expect(html).toContain('class="preview-mermaid"');
    expect(html).toContain("graph TD");
    expect(html).not.toContain("language-mermaid");
    expect(html).not.toContain("code-block");
  });

  it("普通代码块不标记 hasMermaid", () => {
    const { html, hasMermaid } = renderMarkdownPreview("```js\nconst a = 1;\n```\n");
    expect(hasMermaid).toBe(false);
    expect(html).toContain('class="code-block"');
  });

  it("映射同目录图片并对缺失图片渲染占位", () => {
    const { html } = renderMarkdownPreview(
      "![封面](./cover.png)\n\n![缺失](./missing.png)\n\n![远程](https://example.com/a.png)\n",
      {
        imageUrls: {
          "./cover.png": "https://raw.githubusercontent.com/a/b/main/cover.png",
        },
      },
    );
    expect(html).toContain('src="https://raw.githubusercontent.com/a/b/main/cover.png"');
    expect(html).toContain('alt="封面"');
    expect(html).toContain('class="preview-missing-image"');
    expect(html).toContain("图片未上传：./missing.png");
    expect(html).not.toMatch(/<img[^>]*src="\.\/missing\.png"/);
    expect(html).toContain('src="https://example.com/a.png"');
  });

  it("外链补充新窗口与安全属性，过滤危险协议", () => {
    const { html } = renderMarkdownPreview(
      "[外链](https://example.com/a) [站内](/blog/demo) [坏链](javascript:alert(1)) [邮件](mailto:a@b.com)\n",
    );
    expect(html).toContain('href="https://example.com/a"');
    expect(html).toContain('target="_blank"');
    expect(html).toContain('rel="noopener noreferrer"');
    expect(html).toContain('href="/blog/demo"');
    expect(html).not.toContain("javascript:");
    expect(html).toContain('href="mailto:a@b.com"');
  });

  it("不解析原始 HTML，避免向后台页面注入内容", () => {
    const { html } = renderMarkdownPreview(
      "<script>alert(1)</script>\n\n<img src=x onerror=alert(2)>\n\n正常 **文本**\n",
    );
    expect(html).not.toContain("<script");
    expect(html).not.toContain("onerror");
    expect(html).not.toContain("<img");
    expect(html).toContain("<strong>文本</strong>");
  });
});
