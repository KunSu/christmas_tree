'use client';

import { useEffect, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { useStore } from '../store/useStore';
import { distanceToFit } from '../tree/focus';

/** The tree with its star and the photos under its lowest branches, top to bottom (world units). */
const TREE_HEIGHT = 14.5;
/** How close the camera comes to a highlighted photo (the closest the owner can zoom too). */
const PHOTO_DISTANCE = 10;

interface OrbitLike {
  target: THREE.Vector3;
  addEventListener: (type: 'start', listener: () => void) => void;
  removeEventListener: (type: 'start', listener: () => void) => void;
}

/**
 * On a phone, the owner's drawer leaves only a strip of screen for the tree.
 * While the owner edits (`closeUp`), the camera comes closer: the whole tree
 * fills the strip, or, with a photo highlighted, that photo's height of the
 * tree does. It glides back to where it was when the drawer closes. It
 * moves only while it travels, and stops the moment the owner turns or zooms
 * (it still remembers where to glide back to); a different photo brings it
 * close again.
 */
export function CloseUpCamera({ enabled }: { enabled: boolean }) {
  const camera = useThree((s) => s.camera) as THREE.PerspectiveCamera;
  const controls = useThree((s) => s.controls) as unknown as OrbitLike | null;
  const closeUp = useStore((s) => s.closeUp) && enabled;
  const focusY = useStore((s) => s.focus?.y ?? null);
  const before = useRef<{ distance: number; y: number } | null>(null);
  const goal = useRef<{ distance: number; y: number } | null>(null);
  const scratch = useRef(new THREE.Vector3());

  useEffect(() => {
    if (!controls) return;
    if (closeUp) {
      // Reopened while still gliding back: where it was going is where it was.
      before.current ??= goal.current ?? { distance: camera.position.distanceTo(controls.target), y: controls.target.y };
      goal.current =
        focusY === null
          ? { distance: distanceToFit(TREE_HEIGHT, camera.fov), y: 0 }
          : { distance: PHOTO_DISTANCE, y: focusY };
    } else if (before.current) {
      goal.current = before.current;
      before.current = null;
    }
  }, [closeUp, focusY, camera, controls]);

  // The owner takes hold of the camera: it stops travelling, but still remembers where it was.
  useEffect(() => {
    if (!controls) return;
    const stop = () => {
      goal.current = null;
    };
    controls.addEventListener('start', stop);
    return () => controls.removeEventListener('start', stop);
  }, [controls]);

  useFrame((_, delta) => {
    const g = goal.current;
    if (!g || !controls) return;
    const t = Math.min(1, delta * 4);
    const offset = scratch.current.copy(camera.position).sub(controls.target);
    const distance = THREE.MathUtils.lerp(offset.length(), g.distance, t);
    controls.target.y = THREE.MathUtils.lerp(controls.target.y, g.y, t);
    camera.position.copy(controls.target).add(offset.setLength(distance));
    if (Math.abs(distance - g.distance) < 0.01 && Math.abs(controls.target.y - g.y) < 0.01) goal.current = null;
  });

  return null;
}

/**
 * What the scene is doing, as data attributes on the <canvas> for tests and
 * debugging (WebGL draws pixels only): the camera's distance, the photo the
 * drawer points at once it faces the camera, which spot each photo is at,
 * and how many photos are still gliding to theirs.
 */
export function SceneProbe() {
  const frame = useRef(0);
  const world = useRef(new THREE.Vector3());

  useFrame(({ scene, camera, controls, gl }) => {
    if (frame.current++ % 6) return;
    const target = (controls as unknown as OrbitLike | null)?.target ?? new THREE.Vector3();
    const photos: THREE.Object3D[] = [];
    scene.traverse((o) => o.userData.photoId && photos.push(o));
    const slots = photos.map((o) => o.userData.slot as THREE.Vector3);

    let focused = '';
    let moving = 0;
    const atSlot: { id: string; slot: number }[] = [];
    for (const o of photos) {
      const { photoId, number, slot, highlighted, idle } = o.userData;
      if (!idle) continue;
      if (o.position.distanceTo(slot) > 0.05) moving++;
      // Nearest spot on the tree, numbered in hanging order.
      let best = 0;
      slots.forEach((s, i) => {
        if (s.distanceToSquared(o.position) < slots[best].distanceToSquared(o.position)) best = i;
      });
      atSlot.push({ id: photoId, slot: photos[best].userData.number });
      if (highlighted) {
        const w = o.getWorldPosition(world.current);
        const facing = Math.cos(Math.atan2(w.x, w.z) - Math.atan2(camera.position.x, camera.position.z));
        if (facing > 0.97) focused = String(number);
      }
    }
    const el = gl.domElement;
    const set = (name: string, value: string) => el.getAttribute(name) !== value && el.setAttribute(name, value);
    set('data-camera-distance', camera.position.distanceTo(target).toFixed(1));
    set('data-focused-photo', focused);
    set('data-photo-slots', atSlot.sort((a, b) => a.slot - b.slot).map((p) => p.id).join(','));
    set('data-photos-moving', String(moving));
  });

  return null;
}
