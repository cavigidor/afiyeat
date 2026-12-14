import { useState, useEffect, useRef } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useQuery } from '@/lib/screenQuery';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '@/contexts/AuthContext';
import { supabase } from '@/integrations/supabase/client';
import { Plus, Search, ChefHat, ScanLine } from 'lucide-react';
import { CardGridSkeleton } from '@/components/shared/CardGridSkeleton';
import { QueryBoundary, RowsSkeleton } from '@/components/loading/LoadStates';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { RecipeCard } from '@/components/recipes/RecipeCard';
import { RecipeListRow } from '@/components/recipes/RecipeListRow';
import { AddRecipeDialog, type InitialRecipeData } from '@/components/recipes/AddRecipeDialog';
import { ScanConsentDialog, hasScanConsent } from '@/components/recipes/ScanConsentDialog';
import { getEdgeFunctionErrorMessage } from '@/lib/edgeFunctionError';
import { RecipeDetailDialog } from '@/components/recipes/RecipeDetailDialog';
import { ListViewToggle } from '@/components/shared/ListViewToggle';
import { useViewMode } from '@/hooks/useViewMode';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { toast } from 'sonner';
import { Spinner } from '@/components/ui/spinner';
import { errorMessage } from '@/lib/utils';

export interface Recipe {
  id: string;
  user_id: string;
  title: string;
  description: string | null;
  prep_time_minutes: number | null;
  cook_time_minutes: number | null;
  servings: number | null;
  cook_temp: number | null;
  cook_temp_unit: string | null;
  difficulty: string | null;
  ingredients: string[];
  instructions: string[];
  tags: string[] | null;
  image_url: string | null;
  is_public: boolean;
  created_at: string;
  profile?: {
    display_name: string | null;
    username: string | null;
    avatar_emoji: string;
    avatar_color: string;
  } | null;
}

async function fetchRecipesFor(userId: string, activeTab: string): Promise<Recipe[]> {
  let query = supabase
    .from('recipes')
    .select('*')
    .order('created_at', { ascending: false });

  if (activeTab === 'my-recipes') {
    query = query.eq('user_id', userId);
  } else {
    query = query.eq('is_public', true);
  }

  const { data, error } = await query;
  if (error) throw error;

  // Fetch profiles for each recipe
  const recipesWithProfiles = await Promise.all(
    (data || []).map(async (recipe) => {
      const { data: profile } = await supabase
        .from('profiles')
        .select('display_name, username, avatar_emoji, avatar_color')
        .eq('user_id', recipe.user_id)
        .maybeSingle();

      return {
        ...recipe,
        ingredients: Array.isArray(recipe.ingredients) ? recipe.ingredients : [],
        instructions: Array.isArray(recipe.instructions) ? recipe.instructions : [],
        profile,
      } as Recipe;
    }),
  );

  return recipesWithProfiles;
}

interface RecipesProps {
  /**
   * Rendered inside another screen (Explore -> Food -> Recipes) rather
   * than as a page of its own: no page container, and the heading is left
   * to the host screen (kept for screen readers).
   */
  embedded?: boolean;
}

export default function Recipes({ embedded = false }: RecipesProps) {
  const { user, loading: authLoading } = useAuth();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [activeTab, setActiveTab] = useState('discover');
  const [searchQuery, setSearchQuery] = useState('');
  const [addDialogOpen, setAddDialogOpen] = useState(false);
  const [selectedRecipe, setSelectedRecipe] = useState<Recipe | null>(null);
  const [scanning, setScanning] = useState(false);
  const [scanInitialData, setScanInitialData] = useState<InitialRecipeData | null>(null);
  const [tagFilter, setTagFilter] = useState<string | null>(null);
  const [sortBy, setSortBy] = useState<'newest' | 'title' | 'prep_time'>('newest');
  const [viewMode, setViewMode] = useViewMode('recipes');
  const [scanConsentOpen, setScanConsentOpen] = useState(false);
  const scanInputRef = useRef<HTMLInputElement>(null);

  // The first scan asks permission before any photo goes to the AI
  // service (see ScanConsentDialog); after that the button opens the
  // photo picker directly.
  const startScan = () => {
    if (scanning) return;
    if (hasScanConsent()) {
      scanInputRef.current?.click();
    } else {
      setScanConsentOpen(true);
    }
  };

  const handleScanRecipe = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (file.size > 8 * 1024 * 1024) {
      toast.error('Image must be under 8MB');
      return;
    }
    setScanning(true);
    try {
      const base64 = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => {
          const result = reader.result as string;
          resolve(result.split(',')[1] || '');
        };
        reader.onerror = reject;
        reader.readAsDataURL(file);
      });

      const { data, error } = await supabase.functions.invoke('parse-recipe-image', {
        body: { imageBase64: base64, mimeType: file.type },
      });
      if (error) {
        throw new Error(
          await getEdgeFunctionErrorMessage(error, 'Failed to extract recipe'),
        );
      }
      if (data?.error) throw new Error(data.error);

      setScanInitialData(data?.recipe || {});
      setAddDialogOpen(true);
      toast.success('Recipe extracted! Review and fill in any missing details.');
    } catch (err) {
      console.error('Scan recipe failed:', err);
      toast.error(errorMessage(err) || 'Failed to extract recipe');
    } finally {
      setScanning(false);
    }
  };

  useEffect(() => {
    if (!authLoading && !user) {
      navigate('/auth');
    }
  }, [user, authLoading, navigate]);

  const recipesQuery = useQuery({
    queryKey: ['recipes', user?.id, activeTab],
    queryFn: () => fetchRecipesFor(user!.id, activeTab),
    enabled: !!user,
  });
  const recipes = recipesQuery.data ?? [];

  const invalidateRecipes = () =>
    queryClient.invalidateQueries({ queryKey: ['recipes', user?.id] });

  const handleDelete = async (id: string) => {
    const { error } = await supabase.from('recipes').delete().eq('id', id);
    if (error) {
      toast.error('Failed to delete recipe');
    } else {
      toast.success('Recipe deleted');
      invalidateRecipes();
    }
  };

  const availableTags = Array.from(
    new Set(recipes.flatMap((r) => r.tags || [])),
  ).sort();

  const filteredRecipes = recipes
    .filter((recipe) => {
      if (!searchQuery) return true;
      const query = searchQuery.toLowerCase();
      return (
        recipe.title.toLowerCase().includes(query) ||
        recipe.description?.toLowerCase().includes(query) ||
        recipe.tags?.some((tag) => tag.toLowerCase().includes(query)) ||
        recipe.ingredients.some((ing) => ing.toLowerCase().includes(query))
      );
    })
    .filter((recipe) => !tagFilter || recipe.tags?.includes(tagFilter))
    .sort((a, b) => {
      switch (sortBy) {
        case 'title':
          return a.title.localeCompare(b.title);
        case 'prep_time':
          return (a.prep_time_minutes ?? 999) - (b.prep_time_minutes ?? 999);
        default:
          return new Date(b.created_at).getTime() - new Date(a.created_at).getTime();
      }
    });

  const Root = embedded ? 'div' : 'main';

  return (
    <>
      <Root className={embedded ? undefined : 'container py-4 sm:py-8 px-4 sm:px-6 lg:px-8'}>
        <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 sm:gap-4 mb-4 sm:mb-6">
          <h1 className={embedded ? 'sr-only' : 'type-page-title'}>Recipes</h1>
          {/* On phones the search gets its own row - three controls side by
              side squeezed the field down to just its icon. */}
          <div className="flex flex-wrap sm:flex-nowrap items-center gap-2 sm:gap-3 w-full sm:w-auto">
            <div className="relative basis-full sm:basis-auto flex-1 sm:w-64">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
              <Input
                placeholder="Search recipes, ingredients..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="pl-9"
              />
            </div>
            <Button variant="outline" className="flex-1 sm:flex-initial" onClick={startScan} disabled={scanning}>
              {scanning ? (
                <Spinner className="h-4 w-4 mr-2 animate-spin" />
              ) : (
                <ScanLine className="h-4 w-4 mr-2" />
              )}
              {scanning ? 'Scanning…' : 'Scan Recipe'}
            </Button>
            <input
              ref={scanInputRef}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={handleScanRecipe}
              disabled={scanning}
            />
            <ScanConsentDialog
              open={scanConsentOpen}
              onOpenChange={setScanConsentOpen}
              onContinue={() => scanInputRef.current?.click()}
              onTypeInstead={() => {
                setScanInitialData(null);
                setAddDialogOpen(true);
              }}
            />
            <Button className="flex-1 sm:flex-initial" onClick={() => { setScanInitialData(null); setAddDialogOpen(true); }}>
              <Plus className="h-4 w-4 mr-2" />
              Add Recipe
            </Button>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 mb-6">
          <Tabs value={activeTab} onValueChange={setActiveTab}>
            <TabsList>
              <TabsTrigger value="discover">Discover</TabsTrigger>
              <TabsTrigger value="my-recipes">My Recipes</TabsTrigger>
            </TabsList>
          </Tabs>

          <div className="flex flex-wrap items-center gap-2">
            {availableTags.length > 0 && (
              <Select value={tagFilter ?? 'all'} onValueChange={(v) => setTagFilter(v === 'all' ? null : v)}>
                <SelectTrigger className="h-11 w-auto min-w-[120px] gap-1.5 rounded-full border-0 bg-muted px-3.5 font-medium">
                  <SelectValue placeholder="Tag" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All Tags</SelectItem>
                  {availableTags.map((tag) => (
                    <SelectItem key={tag} value={tag}>
                      {tag}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}
            <Select value={sortBy} onValueChange={(v) => setSortBy(v as typeof sortBy)}>
              <SelectTrigger className="h-11 w-auto min-w-[120px] gap-1.5 rounded-full border-0 bg-muted px-3.5 font-medium">
                <SelectValue placeholder="Sort" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="newest">Newest</SelectItem>
                <SelectItem value="title">Title (A-Z)</SelectItem>
                <SelectItem value="prep_time">Prep Time</SelectItem>
              </SelectContent>
            </Select>
            <ListViewToggle value={viewMode} onChange={setViewMode} />
          </div>
        </div>

        {/* CP20: the chosen layout's shape while loading; failures are never "No recipes yet". */}
        <QueryBoundary query={recipesQuery} pending={authLoading} what="recipes"
          skeleton={viewMode === 'list' ? <RowsSkeleton rows={5} /> : <CardGridSkeleton />}>
        {filteredRecipes.length === 0 ? (
          <div className="text-center py-12 bg-card rounded-xl">
            <ChefHat className="h-12 w-12 mx-auto text-muted-foreground/50 mb-4" />
            <h3 className="text-lg font-medium mb-2">
              {activeTab === 'my-recipes' ? 'No recipes yet' : 'No recipes found'}
            </h3>
            <p className="text-muted-foreground mb-4">
              {activeTab === 'my-recipes'
                ? 'Start adding your favorite recipes!'
                : 'Try a different search term'}
            </p>
            {activeTab === 'my-recipes' && (
              <Button onClick={() => setAddDialogOpen(true)}>
                <Plus className="h-4 w-4 mr-2" />
                Add Your First Recipe
              </Button>
            )}
          </div>
        ) : viewMode === 'list' ? (
          <div className="space-y-2">
            {filteredRecipes.map((recipe) => (
              <RecipeListRow
                key={recipe.id}
                recipe={recipe}
                isOwner={recipe.user_id === user?.id}
                onDelete={() => handleDelete(recipe.id)}
                onClick={() => setSelectedRecipe(recipe)}
              />
            ))}
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3 sm:gap-6">
            {filteredRecipes.map((recipe) => (
              <RecipeCard
                key={recipe.id}
                recipe={recipe}
                isOwner={recipe.user_id === user?.id}
                onDelete={() => handleDelete(recipe.id)}
                onClick={() => setSelectedRecipe(recipe)}
              />
            ))}
          </div>
        )}
        </QueryBoundary>
      </Root>

      <AddRecipeDialog
        open={addDialogOpen}
        onOpenChange={(open) => {
          setAddDialogOpen(open);
          if (!open) setScanInitialData(null);
        }}
        onSuccess={invalidateRecipes}
        initialData={scanInitialData}
      />

      <RecipeDetailDialog
        recipe={selectedRecipe}
        open={!!selectedRecipe}
        onOpenChange={(open) => !open && setSelectedRecipe(null)}
        isOwner={selectedRecipe?.user_id === user?.id}
        onDelete={() => {
          if (selectedRecipe) {
            handleDelete(selectedRecipe.id);
            setSelectedRecipe(null);
          }
        }}
        onUpdate={invalidateRecipes}
      />
    </>
  );
}
