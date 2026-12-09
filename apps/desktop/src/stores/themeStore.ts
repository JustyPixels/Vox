import { create } from "zustand";

export type ThemeMode = "dark" | "light";
export type MessageDensity = "comfortable" | "compact";

interface PersistedPrefs {
  theme?: ThemeMode;
  density?: MessageDensity;
  reducedMotion?: boolean;
  uiSoundsEnabled?: boolean;
}

const PREFS_KEY = "vox_appearance_prefs";

function loadPrefs(): PersistedPrefs {
  if (typeof window === "undefined") return {};
  try {
    const raw = window.localStorage.getItem(PREFS_KEY);
    if (!raw) return {};
    return JSON.parse(raw) as PersistedPrefs;
  } catch {
    return {};
  }
}

function savePrefs(prefs: PersistedPrefs): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
  } catch {
    // Ignore storage quota errors
  }
}

function detectOsReducedMotion(): boolean {
  if (typeof window === "undefined" || !window.matchMedia) return false;
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

interface ThemeState {
  theme: ThemeMode;
  density: MessageDensity;
  reducedMotion: boolean;
  uiSoundsEnabled: boolean;
  setTheme: (theme: ThemeMode) => void;
  toggleTheme: () => void;
  setDensity: (density: MessageDensity) => void;
  setReducedMotion: (reduced: boolean) => void;
  setUiSoundsEnabled: (enabled: boolean) => void;
}

function applyThemeToDocument(theme: ThemeMode): void {
  if (typeof document !== "undefined") {
    document.documentElement.dataset.theme = theme;
  }
}

function applyReducedMotionToDocument(reduced: boolean): void {
  if (typeof document !== "undefined") {
    document.documentElement.dataset.reducedMotion = reduced ? "true" : "false";
  }
}

const initial = loadPrefs();
const initialTheme: ThemeMode = initial.theme === "light" ? "light" : "dark";
const initialDensity: MessageDensity = initial.density === "compact" ? "compact" : "comfortable";
const initialReducedMotion: boolean =
  typeof initial.reducedMotion === "boolean" ? initial.reducedMotion : detectOsReducedMotion();
const initialUiSoundsEnabled: boolean =
  typeof initial.uiSoundsEnabled === "boolean" ? initial.uiSoundsEnabled : true;

applyThemeToDocument(initialTheme);
applyReducedMotionToDocument(initialReducedMotion);

export const useThemeStore = create<ThemeState>((set, get) => ({
  theme: initialTheme,
  density: initialDensity,
  reducedMotion: initialReducedMotion,
  uiSoundsEnabled: initialUiSoundsEnabled,
  setTheme: (theme) => {
    applyThemeToDocument(theme);
    const s = get();
    savePrefs({
      theme,
      density: s.density,
      reducedMotion: s.reducedMotion,
      uiSoundsEnabled: s.uiSoundsEnabled,
    });
    set({ theme });
  },
  toggleTheme: () => {
    const next: ThemeMode = get().theme === "dark" ? "light" : "dark";
    get().setTheme(next);
  },
  setDensity: (density) => {
    const s = get();
    savePrefs({
      theme: s.theme,
      density,
      reducedMotion: s.reducedMotion,
      uiSoundsEnabled: s.uiSoundsEnabled,
    });
    set({ density });
  },
  setReducedMotion: (reducedMotion) => {
    applyReducedMotionToDocument(reducedMotion);
    const s = get();
    savePrefs({
      theme: s.theme,
      density: s.density,
      reducedMotion,
      uiSoundsEnabled: s.uiSoundsEnabled,
    });
    set({ reducedMotion });
  },
  setUiSoundsEnabled: (uiSoundsEnabled) => {
    const s = get();
    savePrefs({
      theme: s.theme,
      density: s.density,
      reducedMotion: s.reducedMotion,
      uiSoundsEnabled,
    });
    set({ uiSoundsEnabled });
  },
}));
