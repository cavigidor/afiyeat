import { useNavigate } from 'react-router-dom';
import { Compass } from 'lucide-react';
import { SettingsRow } from '@/components/ui/settings-group';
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
  // CP16: a row in Profile's grouped list (see SettingsGroup), not a card of its own.
  return (
    <SettingsRow
      role="link"
      aria-label="My Passport"
      onClick={() => navigate(MY_PASSPORT_PATH)}
      icon={<Compass />}
      label="My Passport"
      detail={<span data-testid="profile-passport-preview">{preview}</span>}
    />
  );
}
