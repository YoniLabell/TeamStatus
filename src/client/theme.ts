import { useSyncExternalStore } from "react";

/** ההחלה עצמה נעשית ב-public/theme.js. כאן רק קוראים ומשנים את הבחירה. */
export type ThemeChoice = "auto" | "light" | "dark";

let memory: ThemeChoice = "auto";

function readChoice(): ThemeChoice {
  try {
    const value = localStorage.getItem("theme");
    return value === "light" || value === "dark" ? value : "auto";
  } catch {
    return memory;
  }
}

export function setTheme(choice: ThemeChoice) {
  memory = choice;
  try {
    if (choice === "auto") localStorage.removeItem("theme");
    else localStorage.setItem("theme", choice);
  } catch {
    // אחסון חסום: נשארים עם הגדרת המכשיר
  }
  window.dispatchEvent(new Event("theme-choice"));
}

const subscribe = (notify: () => void) => {
  window.addEventListener("theme-applied", notify);
  return () => window.removeEventListener("theme-applied", notify);
};

export const useThemeChoice = () => useSyncExternalStore(subscribe, readChoice);
export const useIsDark = () =>
  useSyncExternalStore(subscribe, () => document.documentElement.dataset.theme === "dark");
