import { QueryCache, MutationCache, QueryClient, useQuery } from "@tanstack/react-query";
import type { Me } from "../shared/api-types";
import { api, ApiError } from "./api";

function onError(error: unknown) {
  if (!(error instanceof ApiError)) return;
  // ה-session פג או בוטל: מוחקים מהזיכרון את כל נתוני המשתמש
  if (error.status === 401 && error.code === "UNAUTHENTICATED") clearSession();
  if (error.code === "PASSWORD_CHANGE_REQUIRED") void queryClient.invalidateQueries({ queryKey: ["me"] });
}

export const queryClient = new QueryClient({
  queryCache: new QueryCache({ onError }),
  mutationCache: new MutationCache({ onError }),
  defaultOptions: {
    queries: {
      staleTime: 10_000,
      networkMode: "always",
      retry: (count, error) =>
        count < 1 && error instanceof ApiError && (error.status === 0 || error.status >= 500),
    },
    // "always": בלי זה הספרייה הייתה משהה פעולה ללא חיבור ושולחת אותה מאוחר יותר ללא ידיעת המשתמש
    mutations: { networkMode: "always", retry: false },
  },
});

export function clearSession() {
  queryClient.removeQueries({ predicate: (q) => q.queryKey[0] !== "me" });
  queryClient.setQueryData(["me"], null);
}

export function useMe() {
  return useQuery<Me | null>({
    queryKey: ["me"],
    queryFn: async () => {
      try {
        return await api<Me>("/me");
      } catch (error) {
        if (error instanceof ApiError && error.status === 401) return null;
        throw error;
      }
    },
    staleTime: 60_000,
  });
}

/** לשימוש בתוך מסכים מוגנים בלבד */
export function useCurrentUser(): Me {
  const { data } = useMe();
  if (!data) throw new Error("no current user");
  return data;
}

export const isManager = (me: Me) => me.role === "manager" || me.managedDepartments.length > 0;

/** מאפשר חזרה רק לנתיב פנימי באתר */
export function safeNext(value: string | null): string {
  return value && /^\/(?![/\\])/.test(value) && !value.startsWith("/login") ? value : "/";
}
