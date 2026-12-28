import { useCallback, useEffect, useState } from "react";

import {
  adminLogin,
  clearStoredAdminToken,
  getStoredAdminToken,
  isAdminAuthError,
  storeAdminToken,
} from "./auth";

export interface AdminAuthState {
  token: string | null;
  /** 首次读取 localStorage 是否已完成（SSR 与首帧为 false） */
  ready: boolean;
  login: (password: string) => Promise<string>;
  logout: () => void;
  /** 鉴权失败时清理本地与内存中的 token */
  invalidate: () => void;
  isAuthError: (error: unknown) => boolean;
}

export function useAdminAuth(): AdminAuthState {
  const [token, setToken] = useState<string | null>(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    setToken(getStoredAdminToken());
    setReady(true);
  }, []);

  const login = useCallback(async (password: string) => {
    const nextToken = await adminLogin(password);
    storeAdminToken(nextToken);
    setToken(nextToken);
    return nextToken;
  }, []);

  const logout = useCallback(() => {
    clearStoredAdminToken();
    setToken(null);
  }, []);

  const invalidate = useCallback(() => {
    clearStoredAdminToken();
    setToken(null);
  }, []);

  return { token, ready, login, logout, invalidate, isAuthError: isAdminAuthError };
}
