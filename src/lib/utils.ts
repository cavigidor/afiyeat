import { clsx, type ClassValue } from "clsx";
import { extendTailwindMerge } from "tailwind-merge";

// CP16: the type-scale classes (index.css) set the font size, so a component default such as `text-lg`
// gives way to a `type-title` passed in by the caller (and the other way round), like any Tailwind size.
const twMerge = extendTailwindMerge({
  extend: {
    classGroups: {
      "font-size": ["type-page-title", "type-title", "type-section", "type-item-name", "type-body", "type-meta", "type-label", "type-caption", "type-number"],
    },
  },
});

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

/** A readable message from anything thrown, for toasts and logs. */
export function errorMessage(error: unknown, fallback = 'Something went wrong'): string {
  if (error instanceof Error && error.message) return error.message;
  if (error && typeof error === 'object' && 'message' in error && typeof error.message === 'string') {
    return error.message || fallback;
  }
  return fallback;
}
