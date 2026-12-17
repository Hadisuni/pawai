'use client';

import { createElement } from 'react';
import Script from 'next/script';
import { usePathname } from 'next/navigation';

const AGENT_ID = process.env.NEXT_PUBLIC_ELEVENLABS_SUPPORT_AGENT_ID;

// Pinned to one published version with a Subresource Integrity hash, so a
// new or tampered upload on the CDN can't run on our pages. The hash is the
// sha384 of dist/index.js in the npm tarball for this exact version. To
// upgrade: bump the version, recompute the hash from the new tarball
// (`npm pack @elevenlabs/convai-widget-embed@X` then
// `openssl dgst -sha384 -binary package/dist/index.js | base64`).
const WIDGET_SRC = 'https://unpkg.com/@elevenlabs/convai-widget-embed@0.34.0/dist/index.js';
const WIDGET_SRI = 'sha384-fee/PavDP/Eam/S1nCXWbfEyeCjEDg9irgI1lj3o5f+JG2I0l9jBfFTf1n6tUZDQ';

// Third-party script stays off pages that hold a login token or a health
// record, whatever happens on the CDN.
const HIDDEN_PREFIXES = ['/dashboard', '/signin', '/record'];

// PAWai Guide — the public level of PAWai: a corner widget on public pages
// that answers general questions and invites profile creation. It receives
// ZERO user data by design (spec §6.3): personalization exists only inside
// the dashboard's Care Agent, which mounts its own widget with pet context.
// Hidden on /dashboard so the two levels never render side by side, and on
// /signin and /record (see HIDDEN_PREFIXES).
// Built with createElement (not JSX) since <elevenlabs-convai> is a custom
// element with no IntrinsicElements typing in @types/react.
export default function SupportWidget() {
  const pathname = usePathname();
  if (!AGENT_ID) return null;
  if (pathname && HIDDEN_PREFIXES.some((p) => pathname.startsWith(p))) return null;

  return (
    <>
      {createElement('elevenlabs-convai', { 'agent-id': AGENT_ID })}
      <Script src={WIDGET_SRC} integrity={WIDGET_SRI} crossOrigin="anonymous" strategy="afterInteractive" async />
    </>
  );
}
