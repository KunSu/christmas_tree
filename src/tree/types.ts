/** Visual style of a tree. Fixed set; new trees always get `classic`. */
export type StylePreset = 'classic' | 'rose';

export interface TreePhoto {
  id: string;
  /** 1 hangs at the top of the tree. */
  position: number;
  /** Small image hung on the tree. */
  thumbUrl: string;
  /** Large image for the zoomed view. */
  fullUrl: string;
  /** May be empty. */
  message: string;
  signature: string | null;
  date: string | null;
}

/** Everything the 3D scene needs to render one tree. */
export interface Tree {
  slug: string;
  name: string | null;
  preset: StylePreset;
  photos: TreePhoto[];
}
