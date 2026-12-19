// Turns Tidal's JSON:API resources into the tracks the page shows.

export interface Track {
  id: string;
  title: string;
  artists: { id: string; name: string }[];
  duration: string; // "3:45"
  artUrl: string | null;
}

export interface Resource {
  id: string;
  type: string;
  attributes?: Record<string, unknown>;
  relationships?: Record<string, { data?: { id: string; type: string }[] } | undefined>;
}

/** Builds tracks in the order of `ids`, skipping any that are missing from `resources`. */
export function buildTracks(ids: string[], resources: Resource[]): Track[] {
  const byKey = new Map(resources.map((resource) => [`${resource.type}:${resource.id}`, resource]));
  const related = (resource: Resource | undefined, relationship: string): Resource[] =>
    (resource?.relationships?.[relationship]?.data ?? []).flatMap(({ type, id }) => byKey.get(`${type}:${id}`) ?? []);

  return ids.flatMap((id) => {
    const track = byKey.get(`tracks:${id}`);
    if (!track) return [];
    const artwork = related(related(track, 'albums')[0], 'coverArt')[0];
    const files = (artwork?.attributes?.['files'] ?? []) as { href: string; meta?: { width?: number } }[];
    const artUrl = (files.find((file) => file.meta?.width === 160) ?? files[0])?.href;
    return [{
      id,
      title: (track.attributes?.['title'] as string | undefined) ?? 'Unknown Track',
      artists: related(track, 'artists').flatMap(({ id: artistId, attributes }) =>
        attributes?.['name'] ? [{ id: artistId, name: attributes['name'] as string }] : []),
      duration: formatDuration(track.attributes?.['duration'] as string | undefined),
      artUrl: artUrl?.startsWith('https://') ? artUrl : null,
    }];
  });
}

/** Formats an ISO 8601 duration like PT3M45S as 3:45. */
export function formatDuration(iso = ''): string {
  const match = /PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?/.exec(iso);
  if (!match) return '';
  const [hours, minutes, seconds] = match.slice(1).map((part) => Number(part ?? 0)) as [number, number, number];
  return formatSeconds(hours * 3600 + minutes * 60 + seconds);
}

export function formatSeconds(total: number): string {
  return `${Math.floor(total / 60)}:${String(Math.floor(total % 60)).padStart(2, '0')}`;
}
