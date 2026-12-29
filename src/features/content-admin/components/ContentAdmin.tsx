import { useCallback, useEffect, useState, type FormEvent } from "react";
import toast from "react-hot-toast";
import { LogIn, LogOut } from "lucide-react";

import { useAdminAuth } from "@features/admin/useAdminAuth";
import { Button } from "@components/ui/button";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@components/ui/card";
import { SpinnerLoader } from "@components/ui/SpinnerLoader";
import { cn } from "@components/lib/utils";
import { fetchMeta, fetchPosts } from "../api";
import type { AdminPostSummary, ContentMeta } from "../types";
import PostEditor from "./PostEditor";
import PostList from "./PostList";

type ContentAdminView =
  | { type: "list" }
  | { type: "new" }
  | { type: "edit"; path: string };

export default function ContentAdmin() {
  const { token, ready, login, logout, invalidate, isAuthError } = useAdminAuth();
  const [password, setPassword] = useState("");
  const [loginLoading, setLoginLoading] = useState(false);
  const [loginError, setLoginError] = useState("");
  const [view, setView] = useState<ContentAdminView>({ type: "list" });
  const [meta, setMeta] = useState<ContentMeta | null>(null);
  const [posts, setPosts] = useState<AdminPostSummary[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const loadData = useCallback(
    async (activeToken: string) => {
      setLoading(true);
      setError("");
      try {
        const [nextMeta, nextPosts] = await Promise.all([
          fetchMeta(activeToken),
          fetchPosts(activeToken),
        ]);
        setMeta(nextMeta);
        setPosts(nextPosts);
      } catch (caught) {
        if (isAuthError(caught)) {
          invalidate();
          return;
        }
        const message =
          caught instanceof Error ? caught.message : "文章列表加载失败";
        setError(message);
        toast.error(message, { duration: 6000 });
      } finally {
        setLoading(false);
      }
    },
    [invalidate, isAuthError],
  );

  useEffect(() => {
    if (!ready) {
      return;
    }
    if (!token) {
      setView({ type: "list" });
      setMeta(null);
      setPosts([]);
      setError("");
      setLoading(false);
      return;
    }
    setView({ type: "list" });
    void loadData(token);
  }, [ready, token, loadData]);

  async function handleLogin(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setLoginLoading(true);
    setLoginError("");
    try {
      await login(password);
      setPassword("");
    } catch (caught) {
      setLoginError(caught instanceof Error ? caught.message : "登录失败");
    } finally {
      setLoginLoading(false);
    }
  }

  function handleLogout() {
    logout();
    setView({ type: "list" });
    setMeta(null);
    setPosts([]);
    setError("");
  }

  function handleAuthError() {
    invalidate();
    setView({ type: "list" });
    setMeta(null);
    setPosts([]);
    setError("");
  }

  if (!ready) {
    return <SpinnerLoader label="正在检查登录状态..." />;
  }

  if (!token) {
    return (
      <Card className="mx-auto max-w-md">
        <CardHeader>
          <CardTitle>文章管理登录</CardTitle>
        </CardHeader>
        <CardContent>
          <form className="space-y-4" onSubmit={handleLogin}>
            <label className="grid gap-2 text-sm font-medium">
              管理员密码
              <input
                type="password"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                autoComplete="current-password"
                required
                className="h-10 rounded-lg border bg-background px-3 text-sm outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
              />
            </label>
            <Button type="submit" disabled={loginLoading}>
              <LogIn />
              {loginLoading ? "登录中" : "登录"}
            </Button>
            {loginError ? (
              <p className="text-sm text-destructive">{loginError}</p>
            ) : null}
          </form>
        </CardContent>
      </Card>
    );
  }

  return (
    <div className={cn("space-y-6", view.type === "list" && "mx-auto max-w-4xl")}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <span className="text-sm text-muted-foreground">
          {view.type === "list"
            ? `共 ${posts.length} 篇文章`
            : view.type === "new"
              ? "新建文章"
              : "编辑文章"}
        </span>
        <div className="flex items-center gap-2">
          <Button type="button" size="sm" variant="outline" asChild>
            <a href="/comment-admin">评论管理</a>
          </Button>
          <Button type="button" size="sm" variant="ghost" onClick={handleLogout}>
            <LogOut />
            退出
          </Button>
        </div>
      </div>

      {view.type === "list" ? (
        loading && posts.length === 0 && !error ? (
          <SpinnerLoader label="正在加载文章..." />
        ) : error && posts.length === 0 ? (
          <Card className="mx-auto max-w-xl">
            <CardHeader>
              <CardTitle>加载失败</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <p className="text-sm text-destructive">{error}</p>
              <Button
                type="button"
                size="sm"
                onClick={() => void loadData(token)}
              >
                重试
              </Button>
            </CardContent>
          </Card>
        ) : (
          <PostList
            posts={posts}
            meta={meta}
            loading={loading}
            error={error}
            onRetry={() => void loadData(token)}
            onOpen={(path) => setView({ type: "edit", path })}
            onNew={() => setView({ type: "new" })}
          />
        )
      ) : view.type === "new" ? (
        <PostEditor
          key="new"
          token={token}
          meta={meta}
          onBack={() => setView({ type: "list" })}
          onSaved={() => void loadData(token)}
          onAuthError={handleAuthError}
        />
      ) : (
        <PostEditor
          key={view.path}
          token={token}
          postPath={view.path}
          meta={meta}
          onBack={() => setView({ type: "list" })}
          onSaved={() => void loadData(token)}
          onAuthError={handleAuthError}
        />
      )}
    </div>
  );
}
