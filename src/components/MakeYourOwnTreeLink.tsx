import Link from 'next/link';

/**
 * Way back to the landing page for a visitor who wants a tree of their own.
 * Same frosted pill as the Memories and music buttons.
 */
export default function MakeYourOwnTreeLink({ className = '' }: { className?: string }) {
  return (
    <Link
      href="/"
      className={`inline-flex h-12 items-center px-6 bg-white/10 backdrop-blur-md border border-white/20 rounded-full text-white font-light hover:bg-white/20 transition-all active:scale-95 shadow-lg text-sm sm:text-base ${className}`}
    >
      Make your own tree
    </Link>
  );
}
