import { afterEach, describe, expect, it, vi } from "vitest";

import {
  ADMIN_TOKEN_STORAGE_KEY,
  adminLogin,
  clearStoredAdminToken,
  getStoredAdminToken,
  isAdminAuthError,
  storeAdminToken,
} from "./auth";
import { AdminApiError } from "./http";

function createMemoryStorage(initial: Record<string, string> = {}) {
  const data = new Map(Object.entries(initial));

  return {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => {
      data.set(key, value);
    },
    removeItem: (key: string) => {
      data.delete(key);
    },
    snapshot: () => Object.fromEntries(data),
  };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("token 存储", () => {
  it("沿用历史 key 以兼容已登录状态", () => {
    expect(ADMIN_TOKEN_STORAGE_KEY).toBe("comment-admin-token");
  });

  it("读取、写入与清理 token", () => {
    const storage = createMemoryStorage();

    expect(getStoredAdminToken(storage)).toBeNull();

    storeAdminToken("token-1", storage);
    expect(storage.snapshot()).toEqual({ "comment-admin-token": "token-1" });
    expect(getStoredAdminToken(storage)).toBe("token-1");

    clearStoredAdminToken(storage);
    expect(getStoredAdminToken(storage)).toBeNull();
  });

  it("空字符串视为未登录", () => {
    const storage = createMemoryStorage({ "comment-admin-token": "" });
    expect(getStoredAdminToken(storage)).toBeNull();
  });

  it("没有 window 时默认存储返回 null", () => {
    expect(getStoredAdminToken()).toBeNull();
  });

  it("存储抛错时不向上抛出", () => {
    const broken = {
      getItem: () => {
        throw new Error("denied");
      },
      setItem: () => {
        throw new Error("quota");
      },
      removeItem: () => {
        throw new Error("denied");
      },
    };

    expect(getStoredAdminToken(broken)).toBeNull();
    expect(() => storeAdminToken("token", broken)).not.toThrow();
    expect(() => clearStoredAdminToken(broken)).not.toThrow();
  });
});

describe("adminLogin", () => {
  it("提交密码并返回 token", async () => {
    const fetchMock = vi.fn(async () =>
      new Response(JSON.stringify({ token: "issued-token" }), {
        status: 200,
        headers: { "content-type": "application/json" },
      }),
    );
    vi.stubGlobal("fetch", fetchMock);

    await expect(adminLogin("secret")).resolves.toBe("issued-token");

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url.endsWith("/api/admin/login")).toBe(true);
    expect(init.method).toBe("POST");
    expect(init.headers).toEqual({ "content-type": "application/json" });
    expect(init.body).toBe(JSON.stringify({ password: "secret" }));
  });

  it("登录失败时透传服务端错误消息", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        new Response(JSON.stringify({ error: { message: "密码错误" } }), {
          status: 401,
          headers: { "content-type": "application/json" },
        }),
      ),
    );

    await expect(adminLogin("wrong")).rejects.toMatchObject({
      name: "AdminApiError",
      message: "密码错误",
      status: 401,
    });
  });

  it("响应缺少 token 时抛出登录响应无效", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(JSON.stringify({}), { status: 200 })),
    );

    await expect(adminLogin("secret")).rejects.toThrow("登录响应无效");
  });
});

describe("isAdminAuthError", () => {
  it("401/403 的 AdminApiError 判定为鉴权失败", () => {
    expect(isAdminAuthError(new AdminApiError("任意消息", 401))).toBe(true);
    expect(isAdminAuthError(new AdminApiError("任意消息", 403))).toBe(true);
  });

  it("其他状态码不因状态码判定为鉴权失败", () => {
    expect(isAdminAuthError(new AdminApiError("服务器错误", 500))).toBe(false);
    expect(isAdminAuthError(new AdminApiError("请求失败，请稍后重试", 400))).toBe(false);
  });

  it("保留消息关键词兜底判断", () => {
    expect(isAdminAuthError(new Error("请先登录"))).toBe(true);
    expect(isAdminAuthError(new Error("认证失败"))).toBe(true);
    expect(isAdminAuthError(new Error("未授权访问"))).toBe(true);
    expect(isAdminAuthError(new Error("评论加载失败"))).toBe(false);
  });

  it("非 Error 值不抛错", () => {
    expect(isAdminAuthError("登录已过期")).toBe(true);
    expect(isAdminAuthError(null)).toBe(false);
    expect(isAdminAuthError(undefined)).toBe(false);
    expect(isAdminAuthError(123)).toBe(false);
  });
});
