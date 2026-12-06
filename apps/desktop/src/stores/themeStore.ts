import { create } from "zustand";

export type ThemeMode = "dark" | "light";
export type MessageDensity = "comfortable" | "compact";

interface ThemeState {
  theme: ThemeMode;
  density: MessageDensity;
  setTheme: (theme: ThemeMode) => void;
  toggleTheme: () => void;
  setDensity: (density: MessageDensity) => void;
}

function applyThemeToDocument(theme: ThemeMode): void {
  if (typeof document !== "undefined") {
    document.documentElement.dataset.theme = theme;
  }
}

export const useThemeStore = create<ThemeState>((set, get) => ({
  theme: "dark",
  density: "comfortable",
  setTheme: (theme) => {
    applyThemeToDocument(theme);
    set({ theme });
  },
  toggleTheme: () => {
    const next: ThemeMode = get().theme === "dark" ? "light" : "dark";
    applyThemeToDocument(next);
    set({ theme: next });
  },
  setDensity: (density) => set({ density }),
}));
