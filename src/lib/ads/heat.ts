// "Hot" ads: lots of visitors AND lots of watchlist entries. Static thresholds are enough for a private
// seller's account; tweak here if the numbers drift.
export type Heat = 'hot' | 'warm' | 'none';

const HOT_VIEWS = 300;
const HOT_WATCHLIST = 20;

export function heatOf(views: number, watchlist: number): Heat {
  if (views >= HOT_VIEWS && watchlist >= HOT_WATCHLIST) return 'hot';
  if ((views >= 150 && watchlist >= 8) || views >= 500 || watchlist >= 15) return 'warm';
  return 'none';
}
