import { memo } from 'react';
import { Card } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { AnimalAvatar } from '@/components/shared/AnimalAvatar';
import { Clock, Users, Trash2 } from 'lucide-react';
import type { Recipe } from '@/pages/Recipes';

interface RecipeListRowProps {
  recipe: Recipe;
  isOwner: boolean;
  onDelete: () => void;
  onClick: () => void;
}

function RecipeListRowImpl({ recipe, isOwner, onDelete, onClick }: RecipeListRowProps) {
  const totalTime = (recipe.prep_time_minutes || 0) + (recipe.cook_time_minutes || 0);

  const getDifficultyColor = (difficulty: string | null) => {
    switch (difficulty) {
      case 'easy':
        return 'bg-[hsl(var(--success-surface))] text-[hsl(var(--success))]';
      case 'medium':
        return 'bg-[hsl(var(--warning-surface))] text-[hsl(var(--warning))]';
      case 'hard':
        return 'bg-[hsl(var(--danger-surface))] text-destructive';
      default:
        return 'bg-muted text-muted-foreground';
    }
  };

  return (
    <Card
      interactive
      className="flex items-center gap-3 p-3 transition-colors hover:bg-muted/40"
      onClick={onClick}
      role="button"
      tabIndex={0}
    >
      <div className="flex-1 min-w-0">
        <div className="flex items-center gap-2 flex-wrap">
          <h3 className="font-medium truncate">{recipe.title}</h3>
          {recipe.difficulty && (
            <Badge className={`text-xs shrink-0 ${getDifficultyColor(recipe.difficulty)}`}>
              {recipe.difficulty}
            </Badge>
          )}
        </div>
        {recipe.description && (
          <p className="text-xs text-muted-foreground truncate mt-0.5">{recipe.description}</p>
        )}
      </div>

      <div className="hidden sm:flex items-center gap-3 text-sm text-muted-foreground shrink-0">
        {totalTime > 0 && (
          <div className="flex items-center gap-1">
            <Clock className="h-3.5 w-3.5" />
            {totalTime} min
          </div>
        )}
        {recipe.servings && (
          <div className="flex items-center gap-1">
            <Users className="h-3.5 w-3.5" />
            {recipe.servings}
          </div>
        )}
      </div>

      <AnimalAvatar
        emoji={recipe.profile?.avatar_emoji}
        color={recipe.profile?.avatar_color}
        className="h-7 w-7 shrink-0"
        emojiClassName="text-xs"
      />

      {isOwner && (
        <Button
          variant="ghost"
          size="icon"
          className="text-destructive hover:text-destructive shrink-0"
          aria-label="Delete recipe"
          onClick={(e) => {
            e.stopPropagation();
            onDelete();
          }}
        >
          <Trash2 className="h-4 w-4" />
        </Button>
      )}
    </Card>
  );
}

export const RecipeListRow = memo(RecipeListRowImpl);
