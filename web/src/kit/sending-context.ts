import { createContext, use } from "react";

export const SendingContext = createContext(false);

export function useSending(): boolean {
  return use(SendingContext);
}
