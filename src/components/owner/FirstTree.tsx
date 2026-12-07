'use client';

import { useRouter } from 'next/navigation';
import NameTreeForm from './NameTreeForm';

/** A new owner's first step: name the tree, then go straight into it. */
export default function FirstTree() {
  const router = useRouter();
  return <NameTreeForm onCreated={(tree) => router.replace(`/t/${tree.slug}`)} />;
}
