import { useMemo, useState } from "react";
import { Plus, RefreshCw } from "lucide-react";

import { Button } from "@components/ui/button";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@components/ui/card";
import { Input } from "@components/ui/input";
import { cn } from "@components/lib/utils";
import type { AdminPostSummary, ContentMeta } from "../types";

const selectClass =
  "h-8 w-full rounded-lg border border-input bg-background px-2.5 text-sm outline-none transition-colors focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 disabled:cursor-not-allowed disabled:opacity-50 dark:bg-input/30";

function formatDisplayDate(value: string) {
  if (!value) {
    return "未设置";
  }
  return value.replace("T", " ").replace(/(?:[+-]\d{2}:\d{2}|Z)$/, "");
}

export interface PostListProps {
  posts: AdminPostSummary[];
  meta: ContentMeta | null;
  loading: boolean;
  error: string;
  onRetry: () => void;
  onOpen: (path: string) => void;
  onNew: () => void;
}

export default function PostList({
  posts,
  meta,
  loading,
  error,
  onRetry,
  onOpen,
  onNew,
}: PostListProps) {
  const [search, setSearch] = useState("");
  const [year, setYear] = useState("");
  const [column, setColumn] = useState("");
  const [tag, setTag] = useState("");
  const [status, setStatus] = useState("");

  const years = useMemo(() => {
    const set = new Set<string>(meta?.years ?? []);
    for (const post of posts) {
      if (post.year) {
        set.add(post.year);
      }
    }
    return [...set].sort((left, right) => right.localeCompare(left));
  }, [meta, posts]);

  const columnOptions = useMemo(() => {
    const map = new Map<string, string>();
    for (const item of meta?.columns ?? []) {
      map.set(item.slug, item.title);
    }
    for (const post of posts) {
      if (post.column && !map.has(post.column.slug)) {
        map.set(post.column.slug, post.column.slug);
      }
    }
    return [...map.entries()].map(([slug, title]) => ({ slug, title }));
  }, [meta, posts]);

  const columnTitleMap = useMemo(
    () => new Map(columnOptions.map((item) => [item.slug, item.title])),
    [columnOptions],
  );

  const tags = useMemo(() => {
    const set = new Set<string>();
    for (const post of posts) {
      for (const item of post.tags ?? []) {
        set.add(item);
      }
    }
    return [...set].sort((left, right) => left.localeCompare(right, "zh-CN"));
  }, [posts]);

  const hasActiveFilters = Boolean(
    search.trim() || year || column || tag || status,
  );

  const filteredPosts = useMemo(() => {
    const keyword = search.trim().toLowerCase();
    return posts.filter((post) => {
      if (
        keyword &&
        !post.title.toLowerCase().includes(keyword) &&
        !post.path.toLowerCase().includes(keyword) &&
        !post.slug.toLowerCase().includes(keyword)
      ) {
        return false;
      }
      if (year && post.year !== year) {
        return false;
      }
      if (column === "__none__") {
        if (post.column) {
          return false;
        }
      } else if (column && post.column?.slug !== column) {
        return false;
      }
      if (tag && !(post.tags ?? []).includes(tag)) {
        return false;
      }
      if (status === "draft" && !post.draft) {
        return false;
      }
      if (status === "published" && post.draft) {
        return false;
      }
      return true;
    });
  }, [posts, search, year, column, tag, status]);

  function clearFilters() {
    setSearch("");
    setYear("");
    setColumn("");
    setTag("");
    setStatus("");
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
        <Input
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          placeholder="搜索标题、slug 或路径"
          aria-label="搜索文章"
          className="h-9 flex-1 px-3 text-sm"
        />
        <div className="flex gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={onRetry}
            disabled={loading}
          >
            <RefreshCw className={loading ? "animate-spin" : ""} />
            刷新
          </Button>
          <Button type="button" size="sm" onClick={onNew}>
            <Plus />
            新建文章
          </Button>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        <select
          value={year}
          onChange={(event) => setYear(event.target.value)}
          aria-label="按年份筛选"
          className={selectClass}
        >
          <option value="">全部年份</option>
          {years.map((item) => (
            <option key={item} value={item}>
              {item} 年
            </option>
          ))}
        </select>
        <select
          value={column}
          onChange={(event) => setColumn(event.target.value)}
          aria-label="按专栏筛选"
          className={selectClass}
        >
          <option value="">全部专栏</option>
          <option value="__none__">未归入专栏</option>
          {columnOptions.map((item) => (
            <option key={item.slug} value={item.slug}>
              {item.title}
            </option>
          ))}
        </select>
        <select
          value={tag}
          onChange={(event) => setTag(event.target.value)}
          aria-label="按标签筛选"
          className={selectClass}
        >
          <option value="">全部标签</option>
          {tags.map((item) => (
            <option key={item} value={item}>
              #{item}
            </option>
          ))}
        </select>
        <select
          value={status}
          onChange={(event) => setStatus(event.target.value)}
          aria-label="按状态筛选"
          className={selectClass}
        >
          <option value="">全部状态</option>
          <option value="draft">草稿</option>
          <option value="published">已发布</option>
        </select>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
        <span>
          显示 {filteredPosts.length} / {posts.length} 篇文章
        </span>
        {hasActiveFilters ? (
          <Button type="button" size="sm" variant="ghost" onClick={clearFilters}>
            清除筛选
          </Button>
        ) : null}
      </div>

      {error ? (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-destructive/20 bg-destructive/5 p-4 text-sm text-destructive">
          <span>{error}</span>
          <Button type="button" size="sm" variant="outline" onClick={onRetry}>
            重试
          </Button>
        </div>
      ) : null}

      {!loading && posts.length === 0 && !error ? (
        <div className="rounded-xl border border-dashed p-8 text-center text-sm text-muted-foreground">
          <p>还没有文章。</p>
          <Button type="button" size="sm" className="mt-3" onClick={onNew}>
            <Plus />
            新建第一篇文章
          </Button>
        </div>
      ) : null}

      {posts.length > 0 && filteredPosts.length === 0 ? (
        <div className="rounded-xl border border-dashed p-8 text-center text-sm text-muted-foreground">
          <p>没有符合筛选条件的文章。</p>
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="mt-3"
            onClick={clearFilters}
          >
            清除筛选
          </Button>
        </div>
      ) : null}

      <div className="space-y-3">
        {filteredPosts.map((post) => (
          <Card
            key={post.path}
            role="button"
            tabIndex={0}
            onClick={() => onOpen(post.path)}
            onKeyDown={(event) => {
              if (event.key === "Enter" || event.key === " ") {
                event.preventDefault();
                onOpen(post.path);
              }
            }}
            className="cursor-pointer gap-3 py-4 transition-colors hover:bg-muted/40 focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
          >
            <CardHeader className="gap-1.5">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <CardTitle className="text-base leading-snug">
                  {post.title || post.slug}
                </CardTitle>
                <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                  {post.parseError ? (
                    <span className="rounded-full border border-destructive/30 bg-destructive/10 px-2 py-0.5 text-[11px] text-destructive">
                      解析异常
                    </span>
                  ) : null}
                  <span
                    className={cn(
                      "rounded-full border px-2 py-0.5 text-[11px] font-medium",
                      post.draft
                        ? "border-amber-500/30 bg-amber-500/10 text-amber-600 dark:text-amber-400"
                        : "border-emerald-500/30 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400",
                    )}
                  >
                    {post.draft ? "草稿" : "已发布"}
                  </span>
                  {post.format === "mdx" ? (
                    <span className="rounded-full border px-2 py-0.5 text-[11px] text-muted-foreground">
                      MDX
                    </span>
                  ) : null}
                </div>
              </div>
              <p className="break-all font-mono text-xs font-normal text-muted-foreground">
                {post.path}
              </p>
            </CardHeader>
            <CardContent className="space-y-2">
              {post.description ? (
                <p className="line-clamp-2 text-sm text-muted-foreground">
                  {post.description}
                </p>
              ) : null}
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs text-muted-foreground">
                <span>发布时间：{formatDisplayDate(post.pubDate)}</span>
                {post.updatedDate ? (
                  <span>更新：{formatDisplayDate(post.updatedDate)}</span>
                ) : null}
                {post.column ? (
                  <span>
                    专栏：{columnTitleMap.get(post.column.slug) ?? post.column.slug} ·
                    第 {post.column.order} 篇
                  </span>
                ) : null}
                {(post.tags ?? []).length > 0 ? (
                  <span className="flex flex-wrap gap-1">
                    {(post.tags ?? []).map((item) => (
                      <span
                        key={item}
                        className="rounded-md bg-muted px-1.5 py-0.5 text-[11px] text-foreground/80"
                      >
                        #{item}
                      </span>
                    ))}
                  </span>
                ) : null}
              </div>
              {post.parseError ? (
                <p className="text-xs text-destructive">解析错误：{post.parseError}</p>
              ) : null}
            </CardContent>
          </Card>
        ))}
      </div>

      {loading && posts.length > 0 ? (
        <p className="text-center text-xs text-muted-foreground">正在刷新文章列表...</p>
      ) : null}
    </div>
  );
}
