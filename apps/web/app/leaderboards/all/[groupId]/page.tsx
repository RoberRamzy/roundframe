import { notFound } from "next/navigation";
import { groupIdPattern } from "../../../api";
import { PublicLeaderboard } from "../../../components/leaderboard";
import { boardSeason, initialState } from "../../../initial-state";

export const metadata = { robots: { index: false, follow: false } };

export default async function GroupLeaderboard({ params }: { params: Promise<{ groupId: string }> }) {
  const [{ groupId }, { initialLanguage, initialTheme, initialEffects }] = await Promise.all([params, initialState()]);
  if (!groupIdPattern.test(groupId)) notFound();
  const season = await boardSeason(`/leaderboards/all/${groupId}/visibility`);
  return <PublicLeaderboard key={groupId} id="all" groupId={groupId} language={initialLanguage} theme={initialTheme} season={season} initialEffects={initialEffects}/>;
}
