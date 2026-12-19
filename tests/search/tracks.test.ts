import { describe, it, expect } from 'vitest';
import { buildTracks, formatDuration } from '../../src/search/tracks';
import type { Resource } from '../../src/search/tracks';

// ─── formatDuration ───────────────────────────────────────────────────────────

describe('formatDuration', () => {
  it('returns empty string for undefined', () => {
    expect(formatDuration(undefined)).toBe('');
  });

  it('handles seconds only', () => {
    expect(formatDuration('PT45S')).toBe('0:45');
  });

  it('handles minutes and seconds', () => {
    expect(formatDuration('PT3M45S')).toBe('3:45');
  });

  it('handles minutes with no seconds', () => {
    expect(formatDuration('PT4M')).toBe('4:00');
  });

  it('pads single-digit seconds', () => {
    expect(formatDuration('PT1M9S')).toBe('1:09');
  });

  it('rolls hours into minutes', () => {
    expect(formatDuration('PT1H2M3S')).toBe('62:03');
  });

  it('returns empty string for non-duration string', () => {
    expect(formatDuration('not-a-duration')).toBe('');
  });
});

// ─── Fixture helpers ──────────────────────────────────────────────────────────

function makeTrack(id: string, overrides: Partial<Resource> = {}): Resource {
  return {
    id,
    type: 'tracks',
    attributes: { title: `Track ${id}`, duration: 'PT3M0S' },
    relationships: {},
    ...overrides,
  };
}

function makeArtist(id: string, name: string): Resource {
  return { id, type: 'artists', attributes: { name } };
}

function makeAlbum(id: string, coverArtId?: string): Resource {
  return {
    id,
    type: 'albums',
    attributes: {},
    relationships: coverArtId
      ? { coverArt: { data: [{ id: coverArtId, type: 'artworks' }] } }
      : {},
  };
}

function makeArtwork(id: string, files: Array<{ href: string; meta?: { width?: number } }>): Resource {
  return { id, type: 'artworks', attributes: { files } };
}

describe('buildTracks', () => {
  it('returns nothing for no IDs', () => {
    expect(buildTracks([], [makeTrack('1')])).toEqual([]);
  });

  it('follows relationship ID order', () => {
    const t1 = makeTrack('1');
    const t2 = makeTrack('2');
    const tracks = buildTracks(['2', '1'], [t1, t2]);
    expect(tracks.map(t => t.id)).toEqual(['2', '1']);
  });

  it('skips track IDs not in included', () => {
    const t1 = makeTrack('1');
    const tracks = buildTracks(['1', 'missing'], [t1]);
    expect(tracks.map(t => t.id)).toEqual(['1']);
  });

  it('falls back to "Unknown Track" when title absent', () => {
    const t = makeTrack('1');
    delete t.attributes!['title'];
    const tracks = buildTracks(['1'], [t]);
    expect(tracks[0]!.title).toBe('Unknown Track');
  });

  it('resolves artist names from included', () => {
    const artist = makeArtist('a1', 'Some Artist');
    const track = makeTrack('t1', {
      relationships: { artists: { data: [{ id: 'a1', type: 'artists' }] } },
    });
    const tracks = buildTracks(['t1'], [track, artist]);
    expect(tracks[0]!.artists).toEqual([{ id: 'a1', name: 'Some Artist' }]);
  });

  it('filters artists missing from included', () => {
    const track = makeTrack('t1', {
      relationships: { artists: { data: [{ id: 'missing-artist', type: 'artists' }] } },
    });
    const tracks = buildTracks(['t1'], [track]);
    expect(tracks[0]!.artists).toEqual([]);
  });

  it('selects 160px artwork when available', () => {
    const artwork = makeArtwork('aw1', [
      { href: 'https://img/80.jpg', meta: { width: 80 } },
      { href: 'https://img/160.jpg', meta: { width: 160 } },
    ]);
    const album = makeAlbum('al1', 'aw1');
    const track = makeTrack('t1', {
      relationships: {
        albums: { data: [{ id: 'al1', type: 'albums' }] },
      },
    });
    const tracks = buildTracks(['t1'], [track, album, artwork]);
    expect(tracks[0]!.artUrl).toBe('https://img/160.jpg');
  });

  it('falls back to first artwork file when no 160px', () => {
    const artwork = makeArtwork('aw1', [
      { href: 'https://img/80.jpg', meta: { width: 80 } },
    ]);
    const album = makeAlbum('al1', 'aw1');
    const track = makeTrack('t1', {
      relationships: {
        albums: { data: [{ id: 'al1', type: 'albums' }] },
      },
    });
    const tracks = buildTracks(['t1'], [track, album, artwork]);
    expect(tracks[0]!.artUrl).toBe('https://img/80.jpg');
  });

  it('sets artUrl to null when no album relationship', () => {
    const track = makeTrack('t1');
    const tracks = buildTracks(['t1'], [track]);
    expect(tracks[0]!.artUrl).toBeNull();
  });

  it('passes duration through formatDuration', () => {
    const track = makeTrack('t1', { attributes: { title: 'T', duration: 'PT2M30S' } });
    const tracks = buildTracks(['t1'], [track]);
    expect(tracks[0]!.duration).toBe('2:30');
  });

  it('ignores artwork that is not served over HTTPS', () => {
    const track = makeTrack('t1', { relationships: { albums: { data: [{ id: 'al1', type: 'albums' }] } } });
    const tracks = buildTracks(['t1'], [track, makeAlbum('al1', 'aw1'), makeArtwork('aw1', [{ href: 'javascript:alert(1)' }])]);
    expect(tracks[0]!.artUrl).toBeNull();
  });
});
