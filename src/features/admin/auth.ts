import { AdminApiError, getAdminApiUrl, readJsonResponse } from "./http";

/** 沿用评论后台的历史 key，保证已登录状态在 /comment-admin 与 /content-admin 之间通用 */
export const ADMIN_TOKEN_STORAGE_KEY = "comment-admin-token";

type StorageLike = Pick<Storage, "getItem" | "setItem" | "removeItem">;

const authErrorKeywords = ["登录", "认证", "授权"];

function resolveStorage(storage?: StorageLike | null): StorageLike | null {
  if (storage !== undefined) {
    return storage;
  }

  try {
    return typeof window === "undefined" ? null : window.localStorage;
  } catch {
    return null;
  }
}

export function getStoredAdminToken(storage?: StorageLike | null): string | null {
  try {
    const value = resolveStorage(storage)?.getItem(ADMIN_TOKEN_STORAGE_KEY);
    return value ? value : null;
  } catch {
    return null;
  }
}

export function storeAdminToken(token: string, storage?: StorageLike | null): void {
  try {
    resolveStorage(storage)?.setItem(ADMIN_TOKEN_STORAGE_KEY, token);
  } catch {
    // 存储不可用（隐私模式、配额已满等）时忽略，登录态仅保留在当前页面内存中
  }
}

export function clearStoredAdminToken(storage?: StorageLike | null): void {
  try {
    resolveStorage(storage)?.removeItem(ADMIN_TOKEN_STORAGE_KEY);
  } catch {
    // 忽略存储清理失败
  }
}

export async function adminLogin(password: string): Promise<string> {
  const response = await fetch(getAdminApiUrl("/api/admin/login"), {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ password }),
  });
  const data = await readJsonResponse<{ token?: string }>(response);

  if (!data.token) {
    throw new Error("登录响应无效");
  }

  return data.token;
}

export function isAdminAuthError(error: unknown): boolean {
  if (error instanceof AdminApiError && (error.status === 401 || error.status === 403)) {
    return true;
  }

  const message = error instanceof Error ? error.message : typeof error === "string" ? error : "";
  return authErrorKeywords.some((keyword) => message.includes(keyword));
}
