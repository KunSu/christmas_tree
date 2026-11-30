import type { Metadata } from 'next';
import Link from 'next/link';
import GradientTitle from '../../components/GradientTitle';
import OwnerPage from '../../components/owner/OwnerPage';

export const metadata: Metadata = { title: 'Privacy · MinionAI Christmas Tree' };

/** Linked from the landing page and from Google's sign-in consent screen. */
export default function PrivacyPage() {
  return (
    <OwnerPage className="mx-auto max-w-2xl px-6 pb-10 pt-12 sm:pt-16">
      <main className="space-y-8 font-light leading-relaxed text-white/75">
        <header>
          <GradientTitle className="text-4xl sm:text-5xl">Privacy</GradientTitle>
          <p className="mt-3 text-sm text-white/50">MinionAI Christmas Tree. Last updated 30 November 2026.</p>
        </header>

        <section className="space-y-2">
          <h2 className="text-xl font-normal text-white/95">What we keep</h2>
          <ul className="list-disc space-y-1 pl-5">
            <li>
              The email address of your Google account, so we know which trees are yours. Google also sends your name
              and profile picture; we store them with your account but don’t show or use them.
            </li>
            <li>The photos you upload. Your browser shrinks them and removes location and camera details before they leave your device.</li>
            <li>The lines and signatures you write on the photos, and the name of the person each tree is for.</li>
          </ul>
          <p>There are no ads or trackers, and the only cookies are the ones that keep you signed in.</p>
        </section>

        <section className="space-y-2">
          <h2 className="text-xl font-normal text-white/95">Who can see it</h2>
          <p>
            Every tree has a long random link. Only people with that link can open the tree and see its photos and
            lines, and they can pass the link on. Only you can change your trees, and nobody else sees your email
            address.
          </p>
          <p>
            Each photo also has its own direct image link. Anyone who has that link can keep opening the photo until it
            is deleted, even after the tree is collapsed.
          </p>
          <p>The data is stored with Supabase and the site runs on Vercel. We don’t sell it or share it with anyone else.</p>
        </section>

        <section className="space-y-2">
          <h2 className="text-xl font-normal text-white/95">Deleting it</h2>
          <p>
            You can take photos off your tree, and you can collapse a tree so its link stops working. To have your
            account and all of its trees and photos deleted for good, write to us at the support email shown on
            Google’s sign-in screen for this site, and we’ll delete all of it.
          </p>
        </section>

        <p className="pt-4">
          <Link href="/" className="underline decoration-white/30 underline-offset-4 hover:text-white">
            Back to the Christmas tree
          </Link>
        </p>
      </main>
    </OwnerPage>
  );
}
