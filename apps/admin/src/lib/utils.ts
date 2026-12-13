import { type ClassValue, clsx } from "clsx";
import { twMerge } from "tailwind-merge";

/** shadcn/ui's standard helper — merges conditional class lists and resolves
 * conflicting Tailwind classes (e.g. a caller's `p-md` overriding a
 * component's default `p-sm`) instead of both landing in the DOM. */
export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}
