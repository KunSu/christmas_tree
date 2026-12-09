import type { Metadata } from 'next';
import Link from 'next/link';
import GradientTitle from '../../components/GradientTitle';
import OwnerPage from '../../components/owner/OwnerPage';

export const metadata: Metadata = { title: 'Privacy' };

/** Linked from the landing page and from Google's sign-in consent screen. */
export default function PrivacyPage() {
  return (
    <OwnerPage className="mx-auto max-w-2xl px-6 pb-10 pt-12 sm:pt-16">
      <main className="space-y-8 font-light leading-relaxed text-white/75">
        <header>
          <GradientTitle className="text-4xl sm:text-5xl">Privacy</GradientTitle>
          <p className="mt-3 text-sm text-white/50">MinionAI Christmas Tree. Last updated 9 December 2026.</p>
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
            <li>
              If you join the wish list on the home page: your first name, last name, email address and country. We use
              them only to email you once, when the site is available where you live.
            </li>
          </ul>
          <p>
            There are no ads and no third-party trackers. The site counts its own visits and clicks, using a random ID
            cookie that holds no name, email address or IP address; we keep these records for 400 days and don’t sell
            them or share them with anyone else. The other cookies are the one that keeps you signed in, that random ID, and,
            when you open a tree that has a PIN, one that remembers that PIN on your device for 30 days so you don’t
            have to type it again.
          </p>
        </section>

        <section className="space-y-2">
          <h2 className="text-xl font-normal text-white/95">Who can see it</h2>
          <p>
            Every tree has a long random link. Only people with that link can open the tree and see its photos and
            lines, and they can pass the link on. Only you can change your trees, and nobody else sees your email
            address.
          </p>
          <p>
            You can also give a tree a 4-digit PIN. It’s optional extra protection: people with the link then need the PIN
            as well before the tree and its photos open. We store only a scrambled form of it (a hash), and after five
            wrong tries in a row the tree waits a while before taking more. Send the PIN separately from the link.
          </p>
          <p>
            Each photo also has its own direct image link, and the PIN doesn’t protect those. Anyone who has that link can keep opening the photo until the
            photo is deleted for good: when you take it off your tree, when you delete the tree permanently, or 30 days after you delete the tree.
          </p>
          <p>The data is stored with Supabase and the site runs on Vercel. We don’t sell it or share it with anyone else.</p>
        </section>

        <section className="space-y-2">
          <h2 className="text-xl font-normal text-white/95">Deleting it</h2>
          <p>
            You can take photos off your tree; they are deleted for good straight away. You can also delete a tree: its
            link stops working at once, and we keep the tree for 30 days so you can restore it. After 30 days the tree,
            its photos and its lines are deleted for good. If you don’t want to wait, choose Delete permanently: the
            tree, its photos and its lines are then deleted right away, and nobody can bring them back. To have your account and all of its trees and photos deleted
            sooner, write to us at the support email shown on Google’s sign-in screen for this site, and we’ll delete all
            of it. The site’s own records of what happened with your account, such as signing in or adding a photo,
            are kept for up to 400 days after each one, without your name or email address.
          </p>
        </section>

        <section className="space-y-2">
          <h2 className="text-xl font-normal text-white/95">The wish list</h2>
          <p>
            Nobody can read the wish list through the site; it is kept in the same database as everything else, and we
            don’t sell it or share it. To have your details removed, write to us at the support email shown on
            Google’s sign-in screen for this site, from the address you signed up with, and we’ll delete them.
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
