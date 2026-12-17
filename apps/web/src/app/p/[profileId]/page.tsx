// The player page, with its profile and first matches from the server, so search
// engines and link previews get the content. The rest happens in ProfileView.
import { getMatches, getProfile } from "@/lib/aoe2companion";
import { profileReplayStats } from "@/lib/profileReplayStats";
import { isHiddenProfile, isMatchId } from "@/lib/validate";
import { ProfileView, type ProfileData } from "./ProfileView";

type Props = { params: Promise<{ profileId: string }> };

export default async function ProfilePage({ params }: Props) {
  const { profileId } = await params;
  let initial: ProfileData | null = null;
  if (isMatchId(profileId) && !isHiddenProfile(profileId)) {
    const id = Number(profileId);
    // Both are cached (the metadata asks for the same profile). On failure the browser tries again.
    initial = await Promise.all([getProfile(id), getMatches(id)])
      .then(async ([profile, matches]) => ({
        profile,
        matches,
        ...(await profileReplayStats(matches, id).catch(() => ({ apm: {}, openings: {} }))),
      }))
      .catch(() => null);
  }
  return <ProfileView initial={initial} />;
}
