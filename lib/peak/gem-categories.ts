// What a Peak Gem can be. Kept apart from gems.ts so screens can use it.
export const GEM_CATEGORIES = {
  holiday: "Sponsored holiday",
  car_insurance: "Car insurance paid off",
  energy: "Gas and energy bills",
  fuel: "Fuel",
  other: "Another treat",
} as const;
export type GemCategory = keyof typeof GEM_CATEGORIES;
export const isGemCategory = (v: unknown): v is GemCategory => typeof v === "string" && Object.hasOwn(GEM_CATEGORIES, v);
export const gemCategoryLabel = (v: string | null | undefined) => (isGemCategory(v) ? GEM_CATEGORIES[v] : GEM_CATEGORIES.other);

/** A Gem with no Choral cost can only be issued by a manager. */
export const tradeable = (gem: { cost: number }) => gem.cost > 0;
