export const DEFAULT_GROUP_ID = "00000000-0000-4000-8000-000000000001";
export const groupIdPattern = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
export type CompetitionGroup = { id: string; name: string; archivedAt?: string | null; rosterKey?: string; season: Season; role?: "SUPER_ADMIN" | "SERVANT" };

export function groupHome(groupId?: string) {
  return groupId && groupId !== DEFAULT_GROUP_ID ? `/groups/${groupId}` : "/";
}

export function groupGradeQuery(groupId?: string, invite?: string) {
  const query = new URLSearchParams();
  if (groupId) query.set("groupId", groupId);
  if (invite) query.set("invite", invite);
  return query.size ? "?" + query.toString() : "";
}

export function overallBoardPath(groupId?: string) {
  return groupId && groupId !== DEFAULT_GROUP_ID ? `/leaderboards/all/${groupId}` : "/leaderboards/all";
}

export type Grade = { id: string; name: string; archivedAt?: string | null; groupArchived?: boolean };
export const gradeAvailable = (grade: Grade) => !grade.archivedAt && !grade.groupArchived;
export const seasons = ["autumn", "winter", "spring", "summer"] as const;
export type Season = typeof seasons[number];
export const defaultSeason: Season = "autumn";
export type Theme = "light" | "dark";
export type Principal = {
  id: string;
  displayName: string;
  role: "STUDENT" | "SERVANT" | "SUPER_ADMIN";
  gradeId?: string;
  groupId?: string;
  guestQuizId?: string;
};
export type Language = "en" | "ar";
export type Translate = (en: string, ar: string) => string;

export class ApiError extends Error {
  constructor(public status: number, message: string, public blockers?: string[]) {
    super(message);
  }
}

export async function apiResponse(path: string, init?: RequestInit) {
  const headers = new Headers(init?.headers);
  if (!headers.has("content-type")) headers.set("content-type", "application/json");
  if (path.startsWith("/admin/") && path !== "/admin/groups" && typeof window !== "undefined" && window.location.pathname === "/staff") {
    const groupId = new URLSearchParams(window.location.search).get("group");
    if (groupId && groupIdPattern.test(groupId)) headers.set("x-competition-group", groupId);
  }
  if (typeof window !== "undefined" && /^(\/student\/|\/competitions\/|\/attempts\/)/.test(path)) {
    const guest = document.querySelector<HTMLElement>("[data-guest-quiz]")?.dataset.guestQuiz;
    if (guest) headers.set("x-roundframe-guest", guest);
  }
  const response = await fetch(`/api${path}`, {
    ...init,
    credentials: "same-origin",
    cache: "no-store",
    headers,
  });
  if (!response.ok) {
    const body = await response.json().catch(() => null);
    const detail = Array.isArray(body?.message) ? body.message.join(" ") : body?.message;
    const blockers = Array.isArray(body?.blockers) ? body.blockers.filter((key: unknown) => typeof key === "string") : undefined;
    throw new ApiError(response.status, typeof detail === "string" ? detail : "", blockers);
  }
  return response;
}

export async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await apiResponse(path, init);
  if (response.status === 204 || response.headers.get("content-length") === "0") return undefined as T;
  return response.json();
}

export function json(method: string, data: unknown = {}): RequestInit {
  return { method, body: JSON.stringify(data) };
}

export function errorText(error: unknown, t: Translate, credentials = false) {
  if (error instanceof ApiError) {
    if (error.status === 429) return t("Too many requests. Wait a moment and try again.", "طلبات كثيرة. انتظر قليلاً ثم حاول مرة أخرى.");
    if (error.status === 401 && credentials) return t("Those details didn’t match. Check them and try again.", "البيانات غير مطابقة. تحقق منها وحاول مرة أخرى.");
    if (error.status === 401) return t("Your session ended. Please sign in again.", "انتهت جلستك. سجل الدخول مرة أخرى.");
    if (error.status === 403) return t("You don’t have permission for this action.", "ليس لديك صلاحية تنفيذ هذا الإجراء.");
    if (error.status === 409 && !credentials) {
      if (error.blockers?.length) {
        const labels: Record<string, string> = {
          students: t("students", "طلاب"), servants: t("staff assignments", "تعيينات الخدام"),
          questions: t("questions", "أسئلة"), competitions: t("competitions", "مسابقات"), attempts: t("attempts", "محاولات"),
          grades: t("grades", "صفوف"), staff: t("staff accounts", "حسابات خدام"),
          leaderboard: t("a published leaderboard", "لوحة ترتيب منشورة"),
        };
        const links = new Intl.ListFormat(t("en", "ar")).format(error.blockers.map(key => labels[key] ?? key));
        return t(`This record is linked to ${links}. Archive it to preserve those records.`, `هذا السجل مرتبط بما يلي: ${links}. يمكنك أرشفته للاحتفاظ بهذه السجلات.`);
      }
      const translations: Record<string, string> = {
        "Close linked open or scheduled competitions before archiving.": "أغلق المسابقات المرتبطة المفتوحة أو المجدولة قبل الأرشفة.",
        "Restore the competition group first": "استعد مجموعة المسابقة أولاً.",
        "Restore the archived grade first": "استعد الصف المؤرشف أولاً.",
      };
      return t(error.message || "This record has changed. Refresh and try again.", translations[error.message] ?? "تغير السجل. حدّث الصفحة وحاول مرة أخرى.");
    }
    if (error.status === 400) return t("Check the information you entered and try again.", "تحقق من المعلومات التي أدخلتها وحاول مرة أخرى.");
  }
  return t("We couldn’t reach the service. Check your connection and try again.", "تعذر الاتصال بالخدمة. تحقق من اتصالك وحاول مرة أخرى.");
}
