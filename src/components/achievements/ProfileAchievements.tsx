import { useNavigate } from 'react-router-dom';
import { Trophy } from 'lucide-react';
import { SettingsRow } from '@/components/ui/settings-group';
import { useAchievements } from '@/hooks/useAchievements';
import { BadgeArt } from './BadgeArt';

/** Profile's entry to Achievements: up to three best badges as a preview. Only on your own profile. */
export function ProfileAchievements() {
  const navigate = useNavigate();
  const { data, isError } = useAchievements();
  const best = (data?.badges ?? []).filter((b) => b.tier > 0).sort((a, b) => b.tier - a.tier || b.progress - a.progress).slice(0, 3);

  // CP16: a row in Profile's grouped list (see SettingsGroup), not a card of its own.
  return (
    <SettingsRow
      role="link"
      aria-label="Achievements"
      onClick={() => navigate('/achievements')}
      icon={<Trophy />}
      label="Achievements"
      // Wraps rather than truncating: at 320px "N of 12 unlocked" was cut off (CP8).
      detail={isError
        ? 'Tap to see your badges'
        : !data
          ? 'Counting your badges…'
          : best.length
            ? `${data.unlockedFamilies} of ${data.badges.length} unlocked`
            : 'Mark things as done to earn badges'}
      trailing={best.length > 0 ? (
        <span className="flex shrink-0 -space-x-2" data-testid="profile-badges">
          {best.map((b, i) => (
            // Narrow phones (under 360px) show the best badge only, so the text keeps its room.
            <span key={b.badge.id} className={i === 0 ? 'inline-flex' : 'hidden min-[360px]:inline-flex'}>
              <BadgeArt emblem={b.badge.emblem} hue={b.badge.hue} tier={b.tier} size={32} />
            </span>
          ))}
        </span>
      ) : undefined}
    />
  );
}
