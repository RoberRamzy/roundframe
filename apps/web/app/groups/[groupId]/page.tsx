import { notFound } from "next/navigation";
import { groupIdPattern } from "../../api";
import { Portal } from "../../components/portal";
import { initialState } from "../../initial-state";

export const metadata = { robots: { index: false, follow: false }, referrer: "no-referrer" };

export default async function GroupPage({ params, searchParams }: {
  params: Promise<{ groupId: string }>; searchParams: Promise<{ invite?: string }>;
}) {
  const [{ groupId }, { invite }] = await Promise.all([params, searchParams]);
  if (!groupIdPattern.test(groupId)) notFound();
  return <Portal key={groupId} groupId={groupId} invite={invite && groupIdPattern.test(invite) ? invite : undefined} {...await initialState({ groupId })}/>;
}
