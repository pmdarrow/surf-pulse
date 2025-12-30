/**
 * Theme context for server-side rendering.
 *
 * The theme is read from the cookie in entry.server.tsx and passed through
 * this context so Layout renders the correct class on <html> server-side.
 */
import { createContext, useContext } from "react";
import type { Theme } from "@/lib/preferences";

const ThemeContext = createContext<Theme>("dark");

export function ThemeProvider({ theme, children }: { theme: Theme; children: React.ReactNode }) {
  return <ThemeContext.Provider value={theme}>{children}</ThemeContext.Provider>;
}

export function useTheme(): Theme {
  return useContext(ThemeContext);
}
