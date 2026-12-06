import { clsx, type ClassValue } from "clsx";
import { extendTailwindMerge } from "tailwind-merge";

// The text sizes added in app.css. Without this they are taken for text colours,
// and dropped whenever a colour follows them.
const twMerge = extendTailwindMerge({ extend: { theme: { text: ["2xs", "compact"] } } });

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}
