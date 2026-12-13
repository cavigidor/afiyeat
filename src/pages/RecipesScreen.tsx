import { ChevronLeft } from 'lucide-react';
import { Navbar } from '@/components/layout/Navbar';
import { useGoBack } from '@/hooks/useGoBack';
import Recipes from './Recipes';

/**
 * Recipes as a screen of its own under Lists (CP3). It used to be a tab inside Explore -> Food; Explore
 * is now the map and preset discovery, so recipes moved next to the person's other saved things.
 */
export default function RecipesScreen() {
  const goBack = useGoBack('/my-lists');
  return (
    <div className="min-h-screen bg-background">
      <Navbar />
      <div className="container px-4 pt-3 sm:px-6 lg:px-8">
        <button type="button" onClick={goBack} className="-ml-2 flex min-h-11 items-center gap-1 rounded-lg px-2 font-medium active-press">
          <ChevronLeft className="h-5 w-5" />
          Lists
        </button>
      </div>
      <Recipes />
    </div>
  );
}
