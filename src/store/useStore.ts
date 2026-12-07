import { create } from 'zustand';

export type AppMode = 'CHAOS' | 'AGGREGATED';
export type PhotoStatus = 'IDLE' | 'ZOOMED' | 'FLIPPED';

interface AppState {
    mode: AppMode;
    selectedPhotoIndex: number | null;
    photoStatus: PhotoStatus;
    
    /** The owner's drawer points at this photo (by id): it grows, turns gold and the tree turns it to the camera. */
    highlightedPhotoId: string | null;
    /** Where on the tree the highlighted photo hangs: its angle round the trunk and its height (set by Ornaments). */
    focus: { angle: number; y: number } | null;
    /** The owner is editing: on a phone the camera comes closer to the little scene left above the drawer. */
    closeUp: boolean;

    // Tree Manipulation
    treePosition: [number, number, number];
    treeRotation: [number, number, number];

    setMode: (mode: AppMode) => void;
    toggleMode: () => void;
    setSelectedPhotoIndex: (index: number | null) => void;
    setPhotoStatus: (status: PhotoStatus) => void;
    setTreeTransform: (position: [number, number, number], rotation: [number, number, number]) => void;
    setHighlightedPhotoId: (id: string | null) => void;
    setFocus: (focus: { angle: number; y: number } | null) => void;
    setCloseUp: (closeUp: boolean) => void;
    
    nextPhoto: () => void;
    prevPhoto: () => void;
}

export const useStore = create<AppState>((set) => ({
    mode: 'AGGREGATED',
    selectedPhotoIndex: null,
    photoStatus: 'IDLE',
    highlightedPhotoId: null,
    focus: null,
    closeUp: false,
    treePosition: [0, 0, 0],
    treeRotation: [0, 0, 0],

    setMode: (mode) => set({ mode }),
    toggleMode: () => set((state) => ({ mode: state.mode === 'CHAOS' ? 'AGGREGATED' : 'CHAOS' })),
    
    setSelectedPhotoIndex: (index) => set({ 
        selectedPhotoIndex: index,
        photoStatus: index !== null ? 'ZOOMED' : 'IDLE'
    }),
    
    setPhotoStatus: (status) => set({ photoStatus: status }),
    
    setTreeTransform: (position, rotation) => set({ treePosition: position, treeRotation: rotation }),
    setHighlightedPhotoId: (id) => set({ highlightedPhotoId: id }),
    setFocus: (focus) => set({ focus }),
    setCloseUp: (closeUp) => set({ closeUp }),

    nextPhoto: () => set((state) => {
        if (state.selectedPhotoIndex === null) return { selectedPhotoIndex: 0, photoStatus: 'ZOOMED' };
        // We don't know the total count here easily without importing data, 
        // but we can handle it in the component or pass it in.
        // For now, just increment and we'll wrap it in the component.
        return { selectedPhotoIndex: state.selectedPhotoIndex + 1 };
    }),

    prevPhoto: () => set((state) => {
        if (state.selectedPhotoIndex === null) return { selectedPhotoIndex: 0, photoStatus: 'ZOOMED' };
        return { selectedPhotoIndex: Math.max(0, state.selectedPhotoIndex - 1) };
    }),
}));
