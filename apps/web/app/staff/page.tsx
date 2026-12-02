import { Portal } from "../components/portal";
import { groupIdPattern } from "../api";
import { initialState } from "../initial-state";
import { notFound } from "next/navigation";

export const metadata = { robots: { index: false, follow: false }, referrer: "no-referrer" };

export default async function StaffPage({ searchParams }: { searchParams: Promise<{ group?: string; setup?: string }> }) {
  const { group, setup } = await searchParams;
  const groupId = group && groupIdPattern.test(group) ? group : undefined;
  const state = await initialState({ staff: true });
  const workspace = groupId && state.initialPrincipal && state.initialPrincipal.role !== 'STUDENT'
    ? await initialState({ groupId }) : state;
  if (groupId && state.initialPrincipal && !workspace.initialPrincipal) notFound();
  return <Portal key={groupId ?? "staff"} staffEntry setup={setup && /^[A-Za-z0-9_-]{43}$/.test(setup) ? setup : undefined} {...workspace}/>;
}
