/* eslint-disable @next/next/no-img-element -- Storage URLs are served as they are; next/image would copy them through the server. */
import type { Metadata } from 'next';
import Link from 'next/link';
import React from 'react';
import GradientTitle from '../components/GradientTitle';
import { GLASS_PANEL, GLASS_PILL } from '../components/glass';
import GoogleSignInButton from '../components/landing/GoogleSignInButton';
import PageLoader from '../components/landing/PageLoader';
import WishlistDialog from '../components/landing/WishlistDialog';
import OwnerPage from '../components/owner/OwnerPage';
import OpenDemoLink from '../events/OpenDemoLink';
import PageView from '../events/PageView';
import TreeView from '../components/TreeView';
import { createClient } from '../lib/supabase/server';
import { currentOrigin } from '../owner/load';
import { DEMO_SLUG } from '../tree/demo';
import { loadTree } from '../tree/loadTree';
import { inHangingOrder } from '../tree/order';
import type { Tree } from '../tree/types';

export const metadata: Metadata = {
  title: { absolute: 'MinionAI Christmas Tree' },
  description: 'Make a Christmas tree of photos for someone you love, and send them the link.',
};

const COPY = {
  headline: 'Make a Christmas tree for someone you love.',
  how: 'Pick some photos, write a line on each, and send them the link.',
  private: 'Only people with the link can open it.',
  s1t: 'Pick the photos',
  s1b: 'Choose the ones that make you smile.',
  s2t: 'Write them a line',
  s2b: 'Turn each photo over and write something only they would get. Sign it if you like.',
  s3t: 'Send the link',
  s3b: 'When they open it, your photos are hanging on the tree. Without the link, nobody else can see it.',
  open: 'Open the demo tree',
  final: 'Who are you making one for?',
  failed: 'Sign-in didn’t finish. Please try again.',
};

async function demoTree(): Promise<Tree | null> {
  try {
    const lookup = await loadTree(DEMO_SLUG);
    return lookup.status === 'found' && lookup.tree.photos.length > 0 ? lookup.tree : null;
  } catch {
    // The landing page still works without its demo.
    return null;
  }
}

async function isSignedIn(): Promise<boolean> {
  const { data } = await (await createClient()).auth.getClaims();
  return Boolean(data?.claims.sub);
}

export default async function Landing({ searchParams }: { searchParams: Promise<{ signin?: string }> }) {
  const [tree, signedIn, origin, { signin }] = await Promise.all([demoTree(), isSignedIn(), currentOrigin(), searchParams]);
  const photos = tree ? inHangingOrder(tree.photos) : [];

  // The failure note shows once, under the first button.
  const cta = (showFailure: boolean, placement: 'hero' | 'footer') => (
    <div className="flex flex-col items-center gap-3 lg:items-start">
      {signedIn ? (
        <Link href="/start" className={`${GLASS_PILL} inline-flex h-12 items-center px-7 text-base`}>
          Go to your trees
        </Link>
      ) : (
        <GoogleSignInButton placement={placement} />
      )}
      {showFailure && signin === 'failed' && !signedIn && <p className="text-sm font-light text-[#ffb4a8]">{COPY.failed}</p>}
      <p className="text-xs font-light text-white/50">
        {COPY.private}{' '}
        <Link href="/privacy" className="underline decoration-white/30 underline-offset-4 hover:text-white/80">
          Privacy
        </Link>
      </p>
    </div>
  );

  return (
    <PageLoader hasTree={Boolean(tree)}>
    <OwnerPage>
      <PageView page="landing" signedIn={signedIn} />
      {/* First screen: the sentence, the button and the real tree. */}
      <section className="mx-auto grid min-h-[100svh] max-w-[1280px] grid-cols-1 content-start px-6 pt-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)] lg:grid-rows-[1fr_auto_1fr] lg:content-stretch lg:gap-x-6 lg:pt-0">
        <GradientTitle className="text-center text-[42px] leading-tight sm:text-6xl lg:col-start-1 lg:row-start-1 lg:self-end lg:text-left">
          Merry Christmas
        </GradientTitle>
        {tree && (
          <div
            data-hero-tree
            className="relative -mx-6 my-2 h-[44svh] lg:col-start-2 lg:row-span-3 lg:row-start-1 lg:mx-0 lg:my-0 lg:h-[88vh] lg:self-center">
            <TreeView tree={tree} page="landing" layout="hero" />
          </div>
        )}
        <div className="pb-10 text-center lg:col-start-1 lg:row-start-2 lg:pb-0 lg:text-left">
          <h2 className="mt-2 text-balance text-2xl font-light leading-snug text-white/90 lg:mt-8 lg:text-[28px]">{COPY.headline}</h2>
          <p className="mx-auto mt-3 max-w-md text-balance text-base font-light leading-relaxed text-white/65 lg:mx-0 lg:text-lg">{COPY.how}</p>
          <div className="mt-7">{cta(true, 'hero')}</div>
        </div>
      </section>

      {/* Everyone sees this, whatever the region and whether signed in or not. */}
      <section className="relative mx-auto max-w-[460px] px-6 pb-2 pt-10 text-center">
        <WishlistDialog />
      </section>

      {photos.length > 0 && (
        <>
          <Step n={1} title={COPY.s1t} body={COPY.s1b}>
            <div className="mx-auto grid max-w-[360px] grid-cols-4 gap-2 sm:gap-3">
              {/* Two rows of four: seven photos and the "+" to add one. */}
              {photos.slice(0, 7).map((p, i) => {
                const picked = [0, 1, 2, 3, 5].includes(i);
                return (
                  <div key={p.id} className={`relative aspect-square overflow-hidden rounded-xl ${picked ? 'ring-2 ring-[#FFD700]' : 'opacity-55'}`}>
                    <img src={p.thumbUrl} alt="" className="h-full w-full object-cover" />
                    {picked && (
                      <span className="absolute right-1.5 top-1.5 grid h-5 w-5 place-items-center rounded-full bg-[#FFD700]">
                        <svg aria-hidden viewBox="0 0 20 20" className="h-3.5 w-3.5" fill="none" stroke="#001a13" strokeWidth="3">
                          <path d="M4 10.5l4 4 8-9" />
                        </svg>
                      </span>
                    )}
                  </div>
                );
              })}
              <div aria-hidden className="grid aspect-square place-items-center rounded-xl border border-dashed border-white/25 text-2xl font-light text-white/45">
                +
              </div>
            </div>
          </Step>

          <Step n={2} title={COPY.s2t} body={COPY.s2b} flip>
            <div className={`${GLASS_PANEL} mx-auto flex max-w-[420px] items-start gap-4 rounded-3xl p-4 sm:p-5`}>
              <img src={photos[0].thumbUrl} alt="" className="h-24 w-20 shrink-0 rounded-lg object-cover sm:h-28 sm:w-24" />
              <div className="min-w-0 flex-1 space-y-2">
                <div className="rounded-xl border border-white/15 bg-black/25 px-3 py-2.5 text-[15px] leading-relaxed text-white/90">
                  {photos[0].message}
                  <span aria-hidden className="ml-px animate-pulse text-[#FFD700]">
                    |
                  </span>
                </div>
                {photos[0].signature && (
                  <div className="rounded-xl border border-white/15 bg-black/25 px-3 py-2 text-[14px] text-white/80">
                    <span className="text-white/40">Signed </span>
                    {photos[0].signature}
                  </div>
                )}
              </div>
            </div>
          </Step>

          <Step n={3} title={COPY.s3t} body={COPY.s3b}>
            <OpenDemoLink
              href={`/t/${DEMO_SLUG}?from=landing`}
              signedIn={signedIn}
              className={`${GLASS_PANEL} group mx-auto block w-full max-w-[420px] rounded-3xl p-5 transition hover:bg-white/[.13]`}>
              <span className="flex items-center gap-4">
                <span
                  aria-hidden
                  className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl"
                  style={{ background: 'radial-gradient(circle at 50% 40%, rgba(255,215,0,.35), rgba(255,215,0,.05))' }}
                >
                  <svg viewBox="0 0 24 24" className="h-6 w-6" fill="#FFD700">
                    <path d="M12 2L15.09 8.26L22 9.27L17 14.14L18.18 21.02L12 17.77L5.82 21.02L7 14.14L2 9.27L8.91 8.26L12 2Z" />
                  </svg>
                </span>
                <span className="min-w-0">
                  <span className="block text-lg text-white/95">Merry Christmas</span>
                  <span className="block break-all font-mono text-[13px] leading-snug text-[#a5f2f3]/90">
                    {origin.replace(/^https?:\/\//, '')}/t/{DEMO_SLUG}
                  </span>
                </span>
              </span>
              <span className="mt-4 flex items-center justify-between border-t border-white/10 pt-3 text-sm text-white/70">
                <span>{COPY.open}</span>
                <span aria-hidden className="transition group-hover:translate-x-1">
                  →
                </span>
              </span>
            </OpenDemoLink>
          </Step>
        </>
      )}

      <section className="px-6 pb-4 pt-8 text-center">
        <p className="text-2xl font-light text-white/90 md:text-3xl">{COPY.final}</p>
        <div className="mt-7 flex justify-center [&>div]:items-center">{cta(false, 'footer')}</div>
      </section>
      <footer className="pb-6 pt-10 text-center text-xs text-white/35">A MinionAI project</footer>
    </OwnerPage>
    </PageLoader>
  );
}

function Step({ n, title, body, flip = false, children }: { n: number; title: string; body: string; flip?: boolean; children: React.ReactNode }) {
  return (
    <section className="mx-auto grid max-w-5xl items-center gap-8 px-6 py-14 md:grid-cols-2 md:gap-16 md:py-20">
      <div className={`text-center md:text-left ${flip ? 'md:order-2' : ''}`}>
        <span aria-hidden className={`${GLASS_PILL} inline-grid h-9 w-9 place-items-center text-sm`}>
          {n}
        </span>
        <h3 className="mt-4 text-2xl text-white/95 md:text-3xl">{title}</h3>
        <p className="mx-auto mt-3 max-w-sm text-base font-light leading-relaxed text-white/65 md:mx-0 md:text-lg">{body}</p>
      </div>
      <div className={`min-w-0 ${flip ? 'md:order-1' : ''}`}>{children}</div>
    </section>
  );
}
