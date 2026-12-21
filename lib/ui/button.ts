/**
 * The dashboard's one button size and shape. Managers compose it with their
 * own colours (`${btn} bg-primary text-primary-foreground`, `${btn} border`),
 * so every button is the same height, weight and radius — sentence case,
 * never uppercase.
 */
export const btn =
  'inline-flex h-9 items-center justify-center gap-1.5 whitespace-nowrap rounded-lg px-3.5 text-sm font-medium transition disabled:cursor-not-allowed disabled:opacity-50'
