// My World preview hooks. In every real build these do nothing: no preview data, no simulated failures.
// Only the click-through demo build (vite.config.ts, mode "demo") swaps this module for
// src/demo/globePreview/achievementOverride.ts, the `?globe` preview's synthetic data sets.
import type { AchievementData } from '@/lib/achievements/compute';

export function globePreviewData(): AchievementData | null {
  return null;
}

export function previewOpenEntry(): undefined {
  return undefined;
}

export function previewForcesFallback(): boolean {
  return false;
}
