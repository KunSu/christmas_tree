import { loadEnvConfig } from '@next/env';
import type { Page } from '@playwright/test';
import { lookupFromGetTree, storagePublicUrl, type GetTreeResponse } from '../../src/tree/lookup';
import type { Tree } from '../../src/tree/types';
import { gradientPng } from './png';

loadEnvConfig(process.cwd());
const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL!;
const PUBLISHABLE_KEY = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!;

/**
 * The tree a visitor should see at /t/<slug>, read the same way the page reads
 * it (anon get_tree). A tree with a PIN needs the right `pin`.
 */
export async function fetchRemoteTree(slug: string, pin?: string): Promise<Tree> {
  const res = await fetch(`${SUPABASE_URL}/rest/v1/rpc/get_tree`, {
    method: 'POST',
    headers: { apikey: PUBLISHABLE_KEY, 'Content-Profile': 'christmas_tree', 'Content-Type': 'application/json' },
    body: JSON.stringify(pin === undefined ? { slug } : { slug, pin }),
  });
  if (!res.ok) throw new Error(`get_tree(${slug}): HTTP ${res.status}`);
  const lookup = lookupFromGetTree(slug, (await res.json()) as GetTreeResponse, SUPABASE_URL);
  if (lookup.status !== 'found') throw new Error(`get_tree(${slug}): ${lookup.status}`);
  return lookup.tree;
}

/** Thumbnails are bluish, large images reddish: the open photo's centre shows which one is on screen. */
const THUMB_RGB: [number, number, number] = [40, 70, 190];
const FULL_RGB: [number, number, number] = [190, 50, 40];

/**
 * Answer every Storage public URL with a local picture so tests spend no
 * Supabase egress. Photos alternate portrait / landscape (by position) and keep
 * the real sizes: 400 px long side for thumbnails, 1600 px for large images.
 * `fullDelayMs` holds large images back to watch the swap happen.
 */
export async function serveStorageLocally(page: Page, tree: Tree, { fullDelayMs = 0 } = {}) {
  const kinds = new Map<string, { kind: 'thumb' | 'full'; portrait: boolean }>();
  for (const p of tree.photos) {
    const portrait = p.position % 2 === 1;
    kinds.set(p.thumbUrl, { kind: 'thumb', portrait });
    kinds.set(p.fullUrl, { kind: 'full', portrait });
  }
  const cache = new Map<string, Buffer>();
  const picture = (kind: 'thumb' | 'full', portrait: boolean) => {
    const key = `${kind}-${portrait}`;
    if (!cache.has(key)) {
      const long = kind === 'thumb' ? 400 : 1600;
      const short = (long * 3) / 4;
      cache.set(key, gradientPng(portrait ? short : long, portrait ? long : short, kind === 'thumb' ? THUMB_RGB : FULL_RGB));
    }
    return cache.get(key)!;
  };

  await page.route(`${storagePublicUrl(SUPABASE_URL, '')}**`, async (route) => {
    const { kind, portrait } = kinds.get(route.request().url()) ?? { kind: 'thumb', portrait: true };
    if (kind === 'full' && fullDelayMs) await new Promise((r) => setTimeout(r, fullDelayMs));
    // The page may have closed while a delayed answer was waiting.
    await route.fulfill({
      status: 200,
      contentType: 'image/png',
      // three.js loads images with crossOrigin="anonymous".
      headers: { 'access-control-allow-origin': '*' },
      body: picture(kind, portrait),
    }).catch(() => {});
  });
}
