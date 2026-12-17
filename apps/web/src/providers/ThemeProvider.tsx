"use client";

import { useAuth, useClerk } from "@clerk/nextjs";
import { useConvexAuth, useMutation, useQuery } from "convex/react";
import { ThemeProvider as NextThemesProvider, useTheme } from "next-themes";
import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { toast } from "sonner";
import { api } from "../../../../convex/_generated/api";

type Mode = "light" | "dark" | "system";
export const themeKey = (id: string) => "gettitonline.theme." + id;

export function ThemeProvider({ children }: { children: ReactNode }) {
  const { userId } = useAuth();
  const key = userId ? themeKey(userId) : "theme";
  return (
    <NextThemesProvider
      key={key}
      storageKey={key}
      attribute="class"
      defaultTheme="system"
      enableSystem
      disableTransitionOnChange
    >
      {userId && <AccountTheme id={userId} />}
      {children}
    </NextThemesProvider>
  );
}

// The existing subject-keyed profile subscription includes preferences. An unlabelled
// getPreferences result couldn't be checked against the current Clerk account.
function AccountTheme({ id }: { id: string }) {
  const auth = useConvexAuth();
  const row = useQuery(
    api.users.getUserByClerkId,
    auth.isAuthenticated && !auth.isLoading ? { clerkId: id } : "skip",
  );
  const { theme, setTheme } = useTheme();
  const mode = row?.clerkId === id && !row.isBanned ? (row.preferences?.themeMode ?? "system") : undefined;
  const applied = useRef<Mode | undefined>(undefined);
  useLayoutEffect(() => {
    // Another tab may already have the next preference. Do not echo a stale snapshot back.
    if (!mode || applied.current === mode) return;
    applied.current = mode;
    if (theme !== mode) setTheme(mode);
  }, [mode, theme, setTheme]);
  return null;
}

// Only gestures write to Convex. The reactive result updates next-themes on every signed-in device.
export function useAccountTheme() {
  const { userId, isLoaded } = useAuth();
  const clerk = useClerk();
  const { theme, resolvedTheme, setTheme } = useTheme();
  const save = useMutation(api.users.updateThemeMode);
  const [saving, setSaving] = useState(false);
  async function setMode(themeMode: Mode) {
    if (!isLoaded || saving || (clerk.user?.id ?? null) !== userId) return;
    if (!userId) return setTheme(themeMode);
    setSaving(true);
    try {
      await save({ themeMode });
    } catch {
      if (clerk.user?.id === userId) toast.error("Could not save theme");
    } finally {
      setSaving(false);
    }
  }
  return { theme, resolvedTheme, setMode, saving };
}
