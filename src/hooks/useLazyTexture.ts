import { useEffect, useState } from 'react';
import * as THREE from 'three';

/**
 * Loads a texture in the background, outside Suspense: returns null until it
 * has loaded (or if it fails), so the caller keeps showing what it already
 * has and nothing suspends. Pass null to load nothing; the texture is freed
 * as soon as the url changes or the caller unmounts.
 */
export function useLazyTexture(url: string | null): THREE.Texture | null {
  const [loaded, setLoaded] = useState<{ url: string; texture: THREE.Texture } | null>(null);

  useEffect(() => {
    if (!url) return;
    let current: THREE.Texture | null = null;
    let cancelled = false;
    // Own manager: the global one drives useProgress and the loading screen.
    new THREE.TextureLoader(new THREE.LoadingManager()).load(
      url,
      (texture) => {
        if (cancelled) {
          texture.dispose();
          return;
        }
        current = texture;
        setLoaded({ url, texture });
      },
      undefined,
      () => {
        // Keep showing the fallback.
      },
    );
    return () => {
      cancelled = true;
      if (current) {
        const disposed = current;
        disposed.dispose();
        // Never hand out a freed texture when the same url comes back.
        setLoaded((prev) => (prev?.texture === disposed ? null : prev));
      }
    };
  }, [url]);

  return url && loaded?.url === url ? loaded.texture : null;
}
