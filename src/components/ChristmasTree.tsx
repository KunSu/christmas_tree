import React, { useEffect, useRef } from 'react';
import { useFrame, useThree, ThreeEvent } from '@react-three/fiber';
import { useStore } from '../store/useStore';
import ParticleTree from './ParticleTree';
import Snowfall from './Snowfall';
import * as THREE from 'three';
import { spinToFace } from '../tree/focus';

interface ChristmasTreeProps {
    isMobile?: boolean;
}

const ChristmasTree: React.FC<ChristmasTreeProps> = ({ isMobile = false }) => {
    const groupRef = useRef<THREE.Group>(null);
    const mode = useStore((state) => state.mode);
    const focusAngle = useStore((state) => state.focus?.angle ?? null);
    // Turning a highlighted photo to the camera: on until it gets there or the visitor spins the tree.
    const aiming = useRef(false);
    useEffect(() => {
        aiming.current = focusAngle !== null;
    }, [focusAngle]);
    // Turning or zooming the camera (OrbitControls) takes over too: stop aiming.
    const controls = useThree((s) => s.controls) as unknown as {
        addEventListener: (type: 'start', listener: () => void) => void;
        removeEventListener: (type: 'start', listener: () => void) => void;
    } | null;
    useEffect(() => {
        if (!controls) return;
        const stop = () => {
            aiming.current = false;
        };
        controls.addEventListener('start', stop);
        return () => controls.removeEventListener('start', stop);
    }, [controls]);

    // Swipe to Spin Logic
    const isDragging = useRef(false);
    const previousPointerX = useRef(0);
    const angularVelocity = useRef(0);
    const friction = 0.95; // Damping factor

    useFrame((state, delta) => {
        if (!groupRef.current) return;

        if (aiming.current && focusAngle !== null && !isDragging.current) {
            const g = groupRef.current;
            const cam = state.camera.position;
            const target = spinToFace(focusAngle, Math.atan2(cam.x, cam.z), g.rotation.y);
            angularVelocity.current = 0;
            // The same easing the photos use to glide.
            g.rotation.y = THREE.MathUtils.lerp(g.rotation.y, target, Math.min(1, delta * 4));
            if (Math.abs(target - g.rotation.y) < 0.002) {
                g.rotation.y = target;
                aiming.current = false;
            }
            return;
        }

        // Apply rotation based on velocity
        groupRef.current.rotation.y += angularVelocity.current * delta * 60; // Normalize to 60fps

        // Apply friction
        if (!isDragging.current) {
            angularVelocity.current *= friction;
        }

        // Stop completely if very slow
        if (Math.abs(angularVelocity.current) < 0.001) {
            angularVelocity.current = 0;
        }
    });

    const handlePointerDown = (e: ThreeEvent<PointerEvent>) => {
        // Only interact if hitting the tree area roughly (or global?)
        // For now, let's make it global on the group, but we might need a hit plane.
        // Actually, the user said "Swipe to Spin", implying anywhere or on the tree.
        // Let's attach events to a invisible mesh or the group if it has content.
        isDragging.current = true;
        aiming.current = false;
        previousPointerX.current = e.pointer.x;
        e.stopPropagation();
    };

    const handlePointerUp = () => {
        isDragging.current = false;
    };

    const handlePointerMove = (e: ThreeEvent<PointerEvent>) => {
        if (isDragging.current) {
            const deltaX = e.pointer.x - previousPointerX.current;
            angularVelocity.current += deltaX * 0.05; // Sensitivity
            previousPointerX.current = e.pointer.x;
        }
    };

    // We need a hit area for the swipe. A simple cylinder or box invisible.
    return (
        <group
            ref={groupRef}
            onPointerDown={handlePointerDown}
            onPointerUp={handlePointerUp}
            onPointerLeave={handlePointerUp}
            onPointerMove={handlePointerMove}
        >
            {/* Hit area for interaction */}
            <mesh visible={false}>
                <cylinderGeometry args={[6, 6, 12, 16]} />
                <meshBasicMaterial />
            </mesh>

            <ParticleTree isMobile={isMobile} />
            <Snowfall isMobile={isMobile} />
        </group>
    );
};

export default ChristmasTree;
