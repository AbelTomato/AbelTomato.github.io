export interface MarkdownSelection {
  start: number;
  end: number;
}

export interface MarkdownEditResult {
  value: string;
  selection: MarkdownSelection;
}

function clampSelection(value: string, selection: MarkdownSelection): MarkdownSelection {
  const start = Math.max(0, Math.min(selection.start, value.length));
  const end = Math.max(start, Math.min(selection.end, value.length));
  return { start, end };
}

/** 用前后缀包裹选中文本；未选中时插入占位文本并选中占位文本 */
export function wrapSelection(
  value: string,
  selection: MarkdownSelection,
  before: string,
  after: string,
  placeholder = "",
): MarkdownEditResult {
  const { start, end } = clampSelection(value, selection);
  const selected = value.slice(start, end);
  const content = selected || placeholder;
  const next = value.slice(0, start) + before + content + after + value.slice(end);
  const contentStart = start + before.length;

  return {
    value: next,
    selection: { start: contentStart, end: contentStart + content.length },
  };
}

/** 插入链接；选中文本作为链接文字，否则使用占位文字，插入后选中 URL 便于替换 */
export function insertLink(
  value: string,
  selection: MarkdownSelection,
  options: { url?: string; placeholder?: string } = {},
): MarkdownEditResult {
  const url = options.url ?? "https://";
  const placeholder = options.placeholder ?? "链接文字";
  const { start, end } = clampSelection(value, selection);
  const selected = value.slice(start, end);
  const label = selected || placeholder;
  const markdown = `[${label}](${url})`;
  const next = value.slice(0, start) + markdown + value.slice(end);
  const urlStart = start + label.length + 3;

  return {
    value: next,
    selection: { start: urlStart, end: urlStart + url.length },
  };
}

function getLineBounds(value: string, selection: MarkdownSelection) {
  const lineStart = selection.start === 0 ? 0 : value.lastIndexOf("\n", selection.start - 1) + 1;
  const nextNewline = value.indexOf("\n", selection.end);
  const lineEnd = nextNewline === -1 ? value.length : nextNewline;
  return { lineStart, lineEnd };
}

/** 将选区覆盖的行设置为指定级别标题（1-6），会先移除已有标题前缀 */
export function setHeading(
  value: string,
  selection: MarkdownSelection,
  level: number,
): MarkdownEditResult {
  const safeLevel = Math.min(6, Math.max(1, Math.trunc(level)));
  const { start, end } = clampSelection(value, selection);
  const { lineStart, lineEnd } = getLineBounds(value, { start, end });
  const prefix = `${"#".repeat(safeLevel)} `;
  const lines = value.slice(lineStart, lineEnd).split("\n");
  const replaced = lines
    .map((line) => `${prefix}${line.replace(/^#{1,6}\s+/, "")}`)
    .join("\n");
  const next = value.slice(0, lineStart) + replaced + value.slice(lineEnd);

  return {
    value: next,
    selection: { start: lineStart, end: lineStart + replaced.length },
  };
}

function padBefore(text: string): string {
  if (!text) {
    return "";
  }
  if (text.endsWith("\n\n")) {
    return "";
  }
  return text.endsWith("\n") ? "\n" : "\n\n";
}

function padAfter(text: string): string {
  if (!text) {
    return "";
  }
  if (text.startsWith("\n\n")) {
    return "";
  }
  return text.startsWith("\n") ? "\n" : "\n\n";
}

function trimBlockSelection(text: string) {
  return text.replace(/^\n+/, "").replace(/\n+$/, "");
}

function insertWrappedBlock(
  value: string,
  selection: MarkdownSelection,
  open: string,
  close: string,
  placeholder: string,
): MarkdownEditResult {
  const { start, end } = clampSelection(value, selection);
  const selected = trimBlockSelection(value.slice(start, end));
  const content = selected || placeholder;
  const before = value.slice(0, start);
  const after = value.slice(end);
  const prefix = padBefore(before);
  const suffix = padAfter(after);
  const block = `${open}\n${content}\n${close}`;
  const next = before + prefix + block + suffix + after;
  const contentStart = before.length + prefix.length + open.length + 1;

  return {
    value: next,
    selection: { start: contentStart, end: contentStart + content.length },
  };
}

export function insertCodeBlock(
  value: string,
  selection: MarkdownSelection,
  language = "",
): MarkdownEditResult {
  const safeLanguage = language.trim().replace(/\s+/g, "");
  return insertWrappedBlock(
    value,
    selection,
    `\`\`\`${safeLanguage}`,
    "```",
    "在这里输入代码",
  );
}

export function insertMathBlock(
  value: string,
  selection: MarkdownSelection,
): MarkdownEditResult {
  return insertWrappedBlock(value, selection, "$$", "$$", "在这里输入公式");
}

export function insertMermaidBlock(
  value: string,
  selection: MarkdownSelection,
): MarkdownEditResult {
  return insertWrappedBlock(
    value,
    selection,
    "```mermaid",
    "```",
    "graph TD\n  A --> B",
  );
}

const TABLE_TEMPLATE = [
  "| 列 1 | 列 2 |",
  "| --- | --- |",
  "| 内容 | 内容 |",
].join("\n");

/** 在光标处插入表格块，并选中第一个表头单元格便于直接输入 */
export function insertTable(
  value: string,
  selection: MarkdownSelection,
): MarkdownEditResult {
  const { start, end } = clampSelection(value, selection);
  const before = value.slice(0, start);
  const after = value.slice(end);
  const prefix = padBefore(before);
  const suffix = padAfter(after);
  const next = before + prefix + TABLE_TEMPLATE + suffix + after;
  const cellStart = before.length + prefix.length + 2;

  return {
    value: next,
    selection: { start: cellStart, end: cellStart + 4 },
  };
}

/** 在光标处插入图片引用；若选中了文字则默认作为 alt 文本 */
export function insertImage(
  value: string,
  selection: MarkdownSelection,
  ref: string,
  alt?: string,
): MarkdownEditResult {
  const { start, end } = clampSelection(value, selection);
  const selected = value.slice(start, end);
  const altText = alt ?? selected;
  const markdown = `![${altText}](${ref})`;
  const next = value.slice(0, start) + markdown + value.slice(end);
  const cursor = start + markdown.length;

  return {
    value: next,
    selection: { start: cursor, end: cursor },
  };
}
