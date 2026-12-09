import { useNavigate } from 'react-router-dom';
import { ChevronRight, Trophy } from 'lucide-react';
import { Card, CardContent } from '@/components/ui/card';
import { useAchievements } from '@/hooks/useAchievements';
import { BadgeArt } from './BadgeArt';

/** Profile's entry to Achievements: up to three best badges as a preview. Only on your own profile. */
export function ProfileAchievements() {
  const navigate = useNavigate();
  const { data, isError } = useAchievements();
  const best = (data?.badges ?? []).filter((b) => b.tier > 0).sort((a, b) => b.tier - a.tier || b.progress - a.progress).slice(0, 3);

  return (
    <Card interactive className="mb-6" onClick={() => navigate('/achievements')} role="link" aria-label="Achievements">
      <CardContent className="flex items-center gap-3 p-4">
        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-primary/10 text-primary">
          <Trophy className="h-5 w-5" />
        </div>
        <div className="min-w-0 flex-1">
          <p className="font-medium">Achievements</p>
          {/* Wraps rather than truncating: at 320px "N of 12 unlocked" was cut off (CP8). */}
          <p className="text-sm text-muted-foreground">
            {isError
              ? 'Tap to see your badges'
              : !data
                ? 'Counting your badges…'
                : best.length
                  ? `${data.unlockedFamilies} of ${data.badges.length} unlocked`
                  : 'Mark things as done to earn badges'}
          </p>
        </div>
        {best.length > 0 && (
          <div className="flex shrink-0 -space-x-2" data-testid="profile-badges">
            {best.map((b, i) => (
              // Narrow phones (under 360px) show the best badge only, so the text keeps its room.
              <span key={b.badge.id} className={i === 0 ? 'inline-flex' : 'hidden min-[360px]:inline-flex'}>
                <BadgeArt emblem={b.badge.emblem} hue={b.badge.hue} tier={b.tier} size={36} />
              </span>
            ))}
          </div>
        )}
        <ChevronRight className="h-5 w-5 shrink-0 text-muted-foreground" />
      </CardContent>
    </Card>
  );
}
