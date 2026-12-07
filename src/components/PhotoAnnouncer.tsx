'use client';

import React, { useMemo } from 'react';
import { useStore } from '../store/useStore';
import { useTree } from '../tree/TreeContext';
import { inHangingOrder } from '../tree/order';
import { composeBackText } from '../tree/backText';

/**
 * Screen-reader text for the photo the visitor opened: which photo is zoomed,
 * and the message once it is flipped (the 3D text itself is not readable).
 */
const PhotoAnnouncer: React.FC = () => {
    const tree = useTree();
    const photos = useMemo(() => inHangingOrder(tree.photos), [tree.photos]);
    const selectedPhotoIndex = useStore((state) => state.selectedPhotoIndex);
    const photoStatus = useStore((state) => state.photoStatus);
    const photo = selectedPhotoIndex === null ? undefined : photos[selectedPhotoIndex];

    let text = '';
    if (photo && photoStatus === 'ZOOMED') text = `Photo ${selectedPhotoIndex! + 1} of ${photos.length}`;
    if (photo && photoStatus === 'FLIPPED') text = composeBackText(photo.message, photo.signature);

    return (
        <p role="status" aria-live="polite" className="sr-only whitespace-pre-line">
            {text}
        </p>
    );
};

export default PhotoAnnouncer;
