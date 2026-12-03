// recently opened exercises and choreographies for home page, kept per browser like theme
export type RecentKind = "exercise" | "choreography";
export type RecentEntry = { kind: RecentKind; id: string; opened_at: string };

const KEY = "recent";
// more than home shows, deleted items are skipped there
const LIMIT = 20;

const isEntry = (value: unknown): value is RecentEntry => {
  const entry = value as RecentEntry;
  return !!entry && (entry.kind === "exercise" || entry.kind === "choreography")
    && typeof entry.id === "string" && typeof entry.opened_at === "string";
};

// newest first, empty when storage is off or holds something else
export function readRecent(): RecentEntry[] {
  try {
    const stored: unknown = JSON.parse(localStorage.getItem(KEY) ?? "[]");
    return Array.isArray(stored) ? stored.filter(isEntry) : [];
  } catch {
    return [];
  }
}

// opened item moved to top, works without storage too, home then falls back to latest changes
export function rememberOpened(kind: RecentKind, id: string) {
  try {
    const rest = readRecent().filter((entry) => entry.kind !== kind || entry.id !== id);
    localStorage.setItem(KEY, JSON.stringify([{ kind, id, opened_at: new Date().toISOString() }, ...rest].slice(0, LIMIT)));
  } catch {
    // storage disabled, nothing to remember
  }
}
