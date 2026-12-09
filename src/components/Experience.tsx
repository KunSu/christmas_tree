'use client';

import React, { Suspense, useState, useEffect, useCallback } from 'react';
import * as THREE from 'three';
import { Canvas } from '@react-three/fiber';
import { Environment, OrbitControls, useProgress } from '@react-three/drei';
import { EffectComposer, Bloom } from '@react-three/postprocessing';
import ChristmasTree from './ChristmasTree';
import { useStore } from '../store/useStore';
import { currentTheme } from '../config/theme';
import { useIsMobile } from '../hooks/useMobile';
import VideoOverlay from './VideoOverlay';
import LoadingScreen from './LoadingScreen';
import WebGLFallback from './WebGLFallback';
import { checkWebGLSupport, WebGLCapabilities } from '../utils/webglDetection';
import VisionLayer from './VisionLayer';
import GestureController from './GestureController';
import { usePresetStyle } from '../tree/TreeContext';
import PhotoAnnouncer from './PhotoAnnouncer';
import { CloseUpCamera, SceneProbe } from './SceneRig';
import GradientTitle from './GradientTitle';
import { usePageLoad } from './landing/PageLoader';
import type { ScenePage } from '../events/sceneLoad';
import { useSceneLoad } from '../events/useSceneLoad';

/**
 * `page`: the whole screen is the tree (heading, music, zoom).
 * `hero`: the tree fills its parent box inside a scrolling page, so it has no
 * heading, Memories button or music of its own and leaves the mouse wheel to
 * the page.
 */
export type ExperienceLayout = 'page' | 'hero';

/**
 * `fill`: a `page` tree sized by its parent box instead of the screen (the
 * owner's page, where the edit drawer takes part of the screen).
 * `page`: which page shows this scene, for its scene_start and scene_load Events.
 * `onStarted`: called once the scene has started (shown), e.g. to record a Visitor's view.
 */
const Experience: React.FC<{ page: ScenePage; layout?: ExperienceLayout; fill?: boolean; onStarted?: () => void }> = ({ page, layout = 'page', fill = false, onStarted }) => {
    const toggleMode = useStore((state) => state.toggleMode);
    const mode = useStore((state) => state.mode);
    const presetStyle = usePresetStyle();
    const isMobile = useIsMobile();
    // A phone's owner, editing: the camera comes close (CloseUpCamera) and the heading steps aside for the tree.
    const closeUp = useStore((state) => state.closeUp) && isMobile && layout === 'page';
    const { active, progress } = useProgress();
    const [started, setStarted] = useState(false);
    // A page-wide loading screen covers this tree: it does not draw its own.
    const pageLoad = usePageLoad();
    const [webglStatus, setWebglStatus] = useState<'checking' | 'supported' | 'unsupported'>('checking');
    const [webglCapabilities, setWebglCapabilities] = useState<WebGLCapabilities | null>(null);

    // Check WebGL support on mount
    useEffect(() => {
        const capabilities = checkWebGLSupport();
        setWebglCapabilities(capabilities);
        setWebglStatus(capabilities.supported ? 'supported' : 'unsupported');

        // Log capabilities for debugging
        if (capabilities.supported) {
            console.log('WebGL capabilities:', {
                webgl2: capabilities.webgl2,
                renderer: capabilities.renderer,
                isLowEnd: capabilities.isLowEnd,
            });
        } else {
            console.warn('WebGL not supported on this device');
        }
    }, []);

    // Retry WebGL check
    const handleRetry = useCallback(() => {
        setWebglStatus('checking');
        setTimeout(() => {
            const capabilities = checkWebGLSupport();
            setWebglCapabilities(capabilities);
            setWebglStatus(capabilities.supported ? 'supported' : 'unsupported');
        }, 100);
    }, []);

    // Fade out loading screen only after initial assets are loaded
    useEffect(() => {
        if (!active && progress === 100) {
            // Small delay for smooth transition
            const timer = setTimeout(() => {
                setStarted(true);
            }, 500);
            return () => clearTimeout(timer);
        }
    }, [active, progress]);

    // How this scene went: shown, or never can be (null while it may still come).
    // Reported from here alone: the scene_load Event and the page's loading screen.
    const outcome = started ? 'ok' : webglStatus === 'unsupported' ? 'unsupported' : null;
    useSceneLoad(page, outcome);
    const treeReady = pageLoad?.treeReady;
    useEffect(() => {
        if (outcome) treeReady?.();
    }, [outcome, treeReady]);
    useEffect(() => {
        if (outcome === 'ok') onStarted?.();
    }, [outcome, onStarted]);

    // Show fallback UI if WebGL is not supported
    if (webglStatus === 'unsupported') {
        // In a page that has other content, just leave the tree out.
        if (layout === 'hero') return null;
        return <WebGLFallback onRetry={handleRetry} />;
    }

    // Show loading while checking WebGL
    if (webglStatus === 'checking') {
        return pageLoad ? null : <LoadingScreen started={false} contained={layout === 'hero'} />;
    }

    // h-dvh, not h-screen: on an iPhone 100vh is the height without the browser's toolbars, so the
    // page would be taller than the screen, start with its bottom hidden and stay scrolled once
    // something (the PIN page's keyboard) scrolls it.
    return (
        <div className={`w-full relative ${layout === 'hero' || fill ? 'h-full' : 'h-dvh'}`}>
            {!pageLoad && <LoadingScreen started={started} contained={layout === 'hero'} />}

            {/* <VisionLayer />
            <GestureController /> */}

            <Canvas
                camera={{
                    position: isMobile ? [0, 2, 40] : [0, 4, 30],
                    fov: isMobile ? 50 : 45
                }}
                gl={{ antialias: false, toneMapping: THREE.ReinhardToneMapping, toneMappingExposure: 1.5 }}
                dpr={webglCapabilities?.isLowEnd ? [1, 1] : [1, 2]}
            >
                <color attach="background" args={[currentTheme.background]} />

                <Suspense fallback={null}>
                    <Environment files="/assets/environment/st_fagans_interior_1k.hdr" />
                    <ChristmasTree isMobile={isMobile} />
                </Suspense>

                <EffectComposer>
                    <Bloom luminanceThreshold={0.5} mipmapBlur intensity={1.5} luminanceSmoothing={0.9} />
                </EffectComposer>

                <OrbitControls
                    makeDefault
                    enablePan={false}
                    enableZoom={layout === 'page'}
                    minDistance={isMobile ? 10 : 10}
                    maxDistance={isMobile ? 30 : 30}
                />
                {/* Only a phone's owner page needs it: on a computer the drawer sits beside the tree. */}
                <CloseUpCamera enabled={isMobile && layout === 'page'} />
                <SceneProbe />
            </Canvas>

            {/* UI Overlay */}
            <div inert={closeUp} className={`absolute top-8 left-0 w-full flex flex-col items-center pointer-events-none gap-4 px-4 transition-opacity ${closeUp ? 'duration-300 opacity-0 [&_*]:!pointer-events-none' : `duration-1000 ${started ? 'opacity-100' : 'opacity-0'}`}`}>
                {layout === 'page' && (
                    <GradientTitle className={`${presetStyle.titleSizeClassName} text-center pointer-events-none break-words max-w-[90vw]`}>
                        Merry Christmas
                    </GradientTitle>
                )}
                {/* The landing page's tree is a picture of the idea, not a tree to play with. */}
                {layout === 'page' && (
                    <button
                        onClick={toggleMode}
                        aria-pressed={mode === 'CHAOS'}
                        className="pointer-events-auto px-6 py-2 bg-white/10 backdrop-blur-md border border-white/20 rounded-full text-white font-light hover:bg-white/20 transition-all text-sm sm:text-base"
                    >
                        Memories
                    </button>
                )}
            </div>


            {layout === 'page' && <VideoOverlay />}
            <PhotoAnnouncer />
        </div>
    );
};

export default Experience;
