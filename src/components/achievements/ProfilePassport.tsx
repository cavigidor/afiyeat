import { useNavigate } from 'react-router-dom';
import { ChevronRight, Compass } from 'lucide-react';
import { Card, CardContent } from '@/components/ui/card';
import { usePassport } from '@/hooks/useAchievements';
import { MY_PASSPORT_PATH, MY_PASSPORT_SUBTITLE } from '@/pages/MyPassport';

/** Profile's entry to My Passport (CP13): a small preview of your own statistics. Only on your own profile. */
export function ProfilePassport() {
  const navigate = useNavigate();
  const { data, isError } = usePassport();
  const preview = isError
    ? MY_PASSPORT_SUBTITLE
    : !data
      ? 'Counting…'
      : data.itemsSaved === 0
        ? MY_PASSPORT_SUBTITLE
        : [
            `${data.experiencesCompleted} ${data.experiencesCompleted === 1 ? 'experience' : 'experiences'}`,
            `${data.itemsSaved} saved`,
            data.countriesVisited.available && data.countriesVisited.countries.length
              ? `${data.countriesVisited.countries.length} ${data.countriesVisited.countries.length === 1 ? 'country' : 'countries'}`
              : null,
          ].filter(Boolean).join(' · ');
  return (
    <Card interactive className="mb-3" onClick={() => navigate(MY_PASSPORT_PATH)} role="link" aria-label="My Passport">
      <CardContent className="flex items-center gap-3 p-4">
        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-primary/10 text-primary">
          <Compass className="h-5 w-5" />
        </div>
        <div className="min-w-0 flex-1">
          <p className="font-medium">My Passport</p>
          <p className="text-sm text-muted-foreground" data-testid="profile-passport-preview">{preview}</p>
        </div>
        <ChevronRight className="h-5 w-5 shrink-0 text-muted-foreground" />
      </CardContent>
    </Card>
  );
}
