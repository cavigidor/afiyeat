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
          <p className="truncate text-sm text-muted-foreground">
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
          <div className="flex -space-x-2" data-testid="profile-badges">
            {best.map((b) => <BadgeArt key={b.badge.id} emblem={b.badge.emblem} hue={b.badge.hue} tier={b.tier} size={36} />)}
          </div>
        )}
        <ChevronRight className="h-5 w-5 shrink-0 text-muted-foreground" />
      </CardContent>
    </Card>
  );
}
