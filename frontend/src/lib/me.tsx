"use client";

import { createContext, useContext } from "react";

export type Me = { id: number; email: string; name: string; role: "admin" | "member"; locale: "id" | "en"; csrf_token: string };

export const MeContext = createContext<Me | null>(null);

export function useMe(): Me {
  const me = useContext(MeContext);
  if (!me) throw new Error("useMe dipakai di luar AppShell");
  return me;
}
