import { cookies } from "next/headers";
import type { Language, Principal, Theme } from "./api";

export async function readLanguage(): Promise<Language> {
  return (await cookies()).get("roundframe-language")?.value === "ar" ? "ar" : "en";
}

async function read<T>(path: string, headers?: HeadersInit): Promise<T | null> {
  const origin = (process.env.API_URL || "http://127.0.0.1:3001").replace(/\/$/, "");
  try {
    const response = await fetch(`${origin}/api${path}`, {
      cache: "no-store", signal: AbortSignal.timeout(10_000), headers,
    });
    return response.ok ? await response.json() as T : null;
  } catch {
    return null;
  }
}

export async function quizEntry(id: string) {
  return read<{ groupId: string | null; guestEntry: boolean }>(`/auth/competition-entry/${id}`);
}

export async function competitionEntryGroup(id: string) {
  return (await quizEntry(id))?.groupId ?? undefined;
}

export async function initialState(options: { groupId?: string; guestQuizId?: string } = {}): Promise<{
  initialLanguage: Language; initialTheme: Theme; initialPrincipal: Principal | null;
}> {
  const env = await cookies();
  const key = options.guestQuizId ? "rf_guest" : "rf_session";
  const session = env.get(key);
  const headers = new Headers(session ? { Cookie: `${key}=${encodeURIComponent(session.value)}` } : {});
  if (options.groupId) headers.set("x-competition-group", options.groupId);
  if (options.guestQuizId) headers.set("x-roundframe-guest", options.guestQuizId);
  return {
    initialTheme: env.get("roundframe-theme")?.value === "dark" ? "dark" : "light",
    initialPrincipal: session ? await read<Principal>("/auth/me", headers) : null,
    initialLanguage: await readLanguage(),
  };
}
