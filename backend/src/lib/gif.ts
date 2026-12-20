import type { GifDTO, GifSearchResponse } from '@chat/shared';
import { env } from '../config/env';
import { AppError } from './errors';

interface TenorFormat {
  url: string;
  dims?: [number, number];
}

interface TenorResult {
  id: string;
  content_description?: string;
  media_formats?: Record<string, TenorFormat | undefined>;
}

interface TenorResponse {
  results?: TenorResult[];
  next?: string;
}

interface GiphyImage {
  url: string;
  width?: string;
  height?: string;
}

interface GiphyResult {
  id: string;
  title?: string;
  images?: {
    fixed_height?: GiphyImage;
    original?: GiphyImage;
  };
}

interface GiphyResponse {
  data?: GiphyResult[];
  pagination?: { total_count?: number; count?: number; offset?: number };
}

function toInt(value: string | undefined, fallback: number): number {
  const parsed = Number.parseInt(value ?? '', 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

async function fetchJson<T>(url: string): Promise<T> {
  let response: Response;
  try {
    response = await fetch(url, { signal: AbortSignal.timeout(8000) });
  } catch {
    throw new AppError(503, 'PROVIDER_UNAVAILABLE', 'GIF service is unreachable right now');
  }
  if (!response.ok) {
    throw new AppError(503, 'PROVIDER_UNAVAILABLE', 'GIF service returned an error');
  }
  return (await response.json()) as T;
}

async function searchTenor(query: string, limit: number, cursor: string | null): Promise<GifSearchResponse> {
  const apiKey = env.TENOR_API_KEY;
  if (!apiKey) throw new AppError(503, 'PROVIDER_UNAVAILABLE', 'GIF search is not configured on the server');
  const base = query.trim().length > 0 ? 'https://tenor.googleapis.com/v2/search' : 'https://tenor.googleapis.com/v2/featured';
  const params = new URLSearchParams({ key: apiKey, limit: String(limit), media_filter: 'tinygif,gif', contentfilter: 'high' });
  if (query.trim().length > 0) params.set('q', query.trim());
  if (cursor) params.set('pos', cursor);
  const body = await fetchJson<TenorResponse>(`${base}?${params.toString()}`);
  const results: GifDTO[] = (body.results ?? [])
    .map((item): GifDTO | null => {
      const preview = item.media_formats?.tinygif;
      const full = item.media_formats?.gif ?? preview;
      if (!preview || !full) return null;
      return {
        id: item.id,
        title: item.content_description ?? '',
        previewUrl: preview.url,
        mediaUrl: full.url,
        width: full.dims?.[0] ?? 200,
        height: full.dims?.[1] ?? 200,
      };
    })
    .filter((item): item is GifDTO => item !== null);
  return { provider: 'tenor', results, next: body.next && body.next.length > 0 ? body.next : null };
}

async function searchGiphy(query: string, limit: number, cursor: string | null): Promise<GifSearchResponse> {
  const apiKey = env.GIPHY_API_KEY;
  if (!apiKey) throw new AppError(503, 'PROVIDER_UNAVAILABLE', 'GIF search is not configured on the server');
  const trimmed = query.trim();
  const base = trimmed.length > 0 ? 'https://api.giphy.com/v1/gifs/search' : 'https://api.giphy.com/v1/gifs/trending';
  const offset = Number.parseInt(cursor ?? '0', 10) || 0;
  const params = new URLSearchParams({ api_key: apiKey, limit: String(limit), offset: String(offset), rating: 'g' });
  if (trimmed.length > 0) params.set('q', trimmed);
  const body = await fetchJson<GiphyResponse>(`${base}?${params.toString()}`);
  const results: GifDTO[] = (body.data ?? [])
    .map((item): GifDTO | null => {
      const preview = item.images?.fixed_height;
      const full = item.images?.original ?? preview;
      if (!preview || !full) return null;
      return {
        id: item.id,
        title: item.title ?? '',
        previewUrl: preview.url,
        mediaUrl: full.url,
        width: toInt(full.width, 200),
        height: toInt(full.height, 200),
      };
    })
    .filter((item): item is GifDTO => item !== null);
  const total = body.pagination?.total_count ?? 0;
  const count = body.pagination?.count ?? results.length;
  const nextOffset = offset + count;
  return { provider: 'giphy', results, next: count > 0 && nextOffset < total ? String(nextOffset) : null };
}

/** Search GIFs through the configured provider (Tenor or GIPHY). */
export async function searchGifs(query: string, limit: number, cursor: string | null): Promise<GifSearchResponse> {
  if (env.GIF_PROVIDER === 'tenor') return searchTenor(query, limit, cursor);
  if (env.GIF_PROVIDER === 'giphy') return searchGiphy(query, limit, cursor);
  throw new AppError(503, 'PROVIDER_UNAVAILABLE', 'GIF search is not configured on the server');
}
