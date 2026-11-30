import type { Tree } from '../../src/tree/types';
import { minnieTree } from './minnie';

/** Trees served by the test-only route /e2e/tree/<name>. */
export const treeFixtures: Record<string, Tree> = {
  minnie: minnieTree,
  // Family photos in the rose style: checks what the preset alone changes.
  'minnie-rose': { ...minnieTree, slug: 'minnie-rose', preset: 'rose' },
};
