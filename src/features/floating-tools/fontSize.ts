export const FONT_SIZE_STORAGE_KEY = "fontScale";
export const FONT_SIZE_DEFAULT = 100;
export const FONT_SIZE_MIN = 60;
export const FONT_SIZE_MAX = 130;

/**
 * 字号基准：滑块上的 100% 对应 html 根字号的 80%（浏览器默认 16px → 12.8px）。
 *
 * 站点的三栏网格、侧栏卡片和正文排版都是按 12.8px 根字号设计的：
 * 直接以 100%（16px）作为默认值会让整站 rem 尺寸放大 25%，
 * 侧栏被挤窄、正文过大，只有手动调到 70%–80% 才接近设计稿。
 * 因此把 100% 重新定义为「设计基准」，实际根字号 = 滑块值 × 80%。
 */
export const FONT_BASE_PERCENT = 80;

export function clampFontScale(value: number): number {
  if (!Number.isFinite(value)) return FONT_SIZE_DEFAULT;
  return Math.min(FONT_SIZE_MAX, Math.max(FONT_SIZE_MIN, Math.round(value)));
}

/** 将滑块比例换算为 html 元素实际使用的 font-size 百分比 */
export function resolveRootFontSizePercent(scale: number): number {
  return (clampFontScale(scale) * FONT_BASE_PERCENT) / 100;
}

export function readStoredFontScale(): number {
  if (typeof window === "undefined") return FONT_SIZE_DEFAULT;

  try {
    const raw = window.localStorage.getItem(FONT_SIZE_STORAGE_KEY);
    if (!raw) return FONT_SIZE_DEFAULT;
    return clampFontScale(Number.parseInt(raw, 10));
  } catch {
    return FONT_SIZE_DEFAULT;
  }
}

export function applyFontScale(scale: number): void {
  const normalized = clampFontScale(scale);
  document.documentElement.style.fontSize = `${resolveRootFontSizePercent(normalized)}%`;

  try {
    window.localStorage.setItem(FONT_SIZE_STORAGE_KEY, String(normalized));
  } catch {
    // 隐私模式等场景下 localStorage 不可用时，仅本次生效
  }
}
