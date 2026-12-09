'use client';

import { useEffect, useRef } from 'react';
import { startSceneAttempt, type SceneAttempt, type ScenePage } from './sceneLoad';

/**
 * One scene attempt per mounted 3D scene: scene_start on mount, then one
 * scene_load as soon as `outcome` says how it went (or after the scene's own
 * 15 s). Unmounting first records no result.
 */
export function useSceneLoad(page: ScenePage, outcome: 'ok' | 'unsupported' | null) {
  const attempt = useRef<SceneAttempt | null>(null);
  useEffect(() => {
    const a = startSceneAttempt(page);
    attempt.current = a;
    return () => {
      a.stop();
      attempt.current = null;
    };
  }, [page]);
  useEffect(() => {
    if (outcome) attempt.current?.finish(outcome);
  }, [outcome]);
}
