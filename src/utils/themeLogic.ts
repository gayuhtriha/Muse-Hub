export type MuseThemeMode = "light" | "dark";

export const THEME_STORAGE_KEY = "musehub_theme_v53";

export interface ThemeMetadata {
  mode: MuseThemeMode;
  label: string;
  shortLabel: string;
  subtitle: string;
  themeColorHex: string;
  htmlClasses: string[];
}

export function normalizeThemeMode(
  raw: unknown,
  fallback: MuseThemeMode = "dark"
): MuseThemeMode {
  if (raw === "light") return "light";
  if (raw === "dark") return "dark";
  return fallback;
}

export function resolveInitialThemeMode(
  storedValue: string | null | undefined,
  systemPrefersLight = false
): MuseThemeMode {
  if (storedValue === "light" || storedValue === "dark") {
    return storedValue;
  }
  return systemPrefersLight ? "light" : "dark";
}

export function toggleThemeMode(current: MuseThemeMode): MuseThemeMode {
  return current === "dark" ? "light" : "dark";
}

export function getThemeMetadata(mode: MuseThemeMode): ThemeMetadata {
  if (mode === "light") {
    return {
      mode: "light",
      label: "Light Liquid Glass",
      shortLabel: "Light",
      subtitle: "Kaca kuarsa terang bergaya Apple Daylight dengan refraksi lembut",
      themeColorHex: "#EDF1F7",
      htmlClasses: ["theme-light"],
    };
  }
  return {
    mode: "dark",
    label: "Dark Liquid Glass",
    shortLabel: "Dark",
    subtitle: "Kaca obsidian spasial bergaya Apple Midnight dengan kilau tepi",
    themeColorHex: "#07090F",
    htmlClasses: ["dark", "theme-dark"],
  };
}

export function loadInitialThemeMode(): MuseThemeMode {
  if (typeof window === "undefined") {
    return "dark";
  }
  try {
    const stored = window.localStorage.getItem(THEME_STORAGE_KEY);
    const prefersLight =
      typeof window.matchMedia === "function" &&
      window.matchMedia("(prefers-color-scheme: light)").matches;
    return resolveInitialThemeMode(stored, prefersLight);
  } catch {
    return "dark";
  }
}

export function applyThemeToDocument(mode: MuseThemeMode): void {
  if (typeof document === "undefined") return;
  const meta = getThemeMetadata(mode);
  const root = document.documentElement;
  root.classList.remove("dark", "theme-dark", "theme-light");
  for (const cls of meta.htmlClasses) {
    root.classList.add(cls);
  }
  root.style.colorScheme = mode;
  root.dataset.theme = mode;

  const themeMetaTag = document.querySelector('meta[name="theme-color"]');
  if (themeMetaTag) {
    themeMetaTag.setAttribute("content", meta.themeColorHex);
  }

  try {
    window.localStorage.setItem(THEME_STORAGE_KEY, mode);
  } catch {
    // Ignore storage quota restrictions
  }
}
