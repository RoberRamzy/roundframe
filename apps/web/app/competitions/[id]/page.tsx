import { notFound } from "next/navigation";
import { groupIdPattern } from "../../api";
import { Portal } from "../../components/portal";
import { initialState, quizEntry } from "../../initial-state";

export const metadata = { robots: { index: false, follow: false }, referrer: "no-referrer" };

export default async function Page({ params, searchParams }: {
  params: Promise<{ id: string }>; searchParams: Promise<{ invite?: string }>;
}) {
  const [{ id }, { invite }] = await Promise.all([params, searchParams]);
  if (!groupIdPattern.test(id)) notFound();
  const rosterInvite = invite && groupIdPattern.test(invite) ? invite : undefined;
  const entry = await quizEntry(id, rosterInvite);
  if (!entry?.groupId) notFound();
  const state = await initialState(entry.guestEntry ? { guestQuizId: id, season: entry.season } : { groupId: entry.groupId, season: entry.season });
  return <Portal key={id} competitionId={id} groupId={entry.groupId} guestEntry={entry.guestEntry}
    invite={rosterInvite} {...state}/>;
}
