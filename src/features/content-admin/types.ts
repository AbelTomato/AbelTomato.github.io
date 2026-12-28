export type PostFormat = "md" | "mdx";

export interface ColumnReference {
  slug: string;
  order: number;
}

export interface ChangelogEntry {
  date: string;
  note: string;
}

/** 与服务端 postFrontmatterSchema 输出保持一致 */
export interface PostFrontmatter {
  title: string;
  description: string;
  pubDate: string;
  updatedDate?: string;
  changelog?: ChangelogEntry[];
  heroImage?: string;
  tags?: string[];
  column?: ColumnReference;
  draft: boolean;
  author: string;
  comments: boolean;
}

/** 保存请求里可省略默认值字段的 frontmatter */
export interface PostFrontmatterInput {
  title: string;
  description: string;
  pubDate: string;
  updatedDate?: string;
  changelog?: ChangelogEntry[];
  heroImage?: string;
  tags?: string[];
  column?: ColumnReference;
  draft?: boolean;
  author?: string;
  comments?: boolean;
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

export interface SavePostInput {
  path?: string;
  slug: string;
  year: string;
  frontmatter: PostFrontmatterInput;
  body: string;
  baseSha?: string;
}

export interface SavePostResult {
  path: string;
  year: string;
  slug: string;
  format: PostFormat;
  sha: string;
  commitSha: string;
}

export interface UploadAssetInput {
  path: string;
  filename: string;
  contentType: string;
  dataBase64: string;
}

export interface UploadAssetResult {
  ref: string;
  filename: string;
  path: string;
  sha: string;
  commitSha: string;
}
