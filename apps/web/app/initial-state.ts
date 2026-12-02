import { cookies } from "next/headers";
import { defaultSeason, type Language, type Principal, type Season, type Theme } from "./api";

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

function rosterSearch(groupId?: string, invite?: string) {
  const query = new URLSearchParams();
  if (groupId) query.set("groupId", groupId);
  if (invite) query.set("invite", invite);
  return query.size ? `?${query}` : "";
}

export async function quizEntry(id: string, invite?: string) {
  const token = (await cookies()).get("rf_session")?.value;
  return read<{ groupId: string | null; guestEntry: boolean; season?: Season }>(
    `/auth/competition-entry/${id}${rosterSearch(undefined, invite)}`,
    token ? { Cookie: `rf_session=${encodeURIComponent(token)}` } : undefined,
  );
}

export async function boardSeason(path: string): Promise<Season> {
  return (await read<{ season?: Season }>(path))?.season ?? defaultSeason;
}

export async function competitionEntryGroup(id: string) {
  return (await quizEntry(id))?.groupId ?? undefined;
}

export async function initialState(options: { groupId?: string; guestQuizId?: string; invite?: string; season?: Season; staff?: boolean } = {}): Promise<{
  initialLanguage: Language; initialTheme: Theme; initialPrincipal: Principal | null; initialSeason: Season; initialEffects: boolean;
}> {
  const env = await cookies();
  const key = options.guestQuizId ? "rf_guest" : "rf_session";
  const session = env.get(key);
  const headers = new Headers(session ? { Cookie: `${key}=${encodeURIComponent(session.value)}` } : {});
  if (options.groupId) headers.set("x-competition-group", options.groupId);
  if (options.guestQuizId) headers.set("x-roundframe-guest", options.guestQuizId);
  const principal = session ? await read<Principal>("/auth/me", headers) : null;
  const workspaceId = options.groupId ?? (options.staff && principal?.role !== "STUDENT" ? principal?.groupId : undefined);
  const appearance = !options.season && workspaceId && !options.guestQuizId
    ? await read<{ season?: Season }>(`/auth/workspace-appearance${rosterSearch(workspaceId, options.invite)}`, headers)
    : null;
  return {
    initialEffects: env.get("roundframe-effects")?.value !== "off",
    initialSeason: options.season ?? appearance?.season ?? defaultSeason,
    initialTheme: env.get("roundframe-theme")?.value === "dark" ? "dark" : "light",
    initialPrincipal: principal,
    initialLanguage: await readLanguage(),
  };
}
