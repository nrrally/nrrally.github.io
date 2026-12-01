import React, { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import PublishedPublic from './PublishedPublic';
import './public.css';

function Root() {
  const [hash, setHash] = useState(window.location.hash);
  useEffect(() => {
    const changed = () => setHash(window.location.hash);
    window.addEventListener('hashchange', changed);
    return () => window.removeEventListener('hashchange', changed);
  }, []);
  return <>
    <PublishedPublic hash={hash} rootRoutes />
    <aside className="site-disclosure" aria-label="Independent site disclosure">
      <p><strong>Independent rally archive.</strong> Results are transcribed from official classification documents,
        normally final; provisional or unclear sources are labelled. Standings and graphs are derived here.
        For official decisions or any discrepancy, consult <a href="https://nrcsa.co.za/">NRC South Africa</a> and
        {' '}<a href="https://motorsport.co.za/">Motorsport South Africa</a>, not this site.
        {' '}<a href="/disclaimer.html">Full disclaimer</a>. <a href="/privacy.html">Privacy &amp; analytics</a>.
        {' '}<a href="/admin/">Admin sign-in</a>. <a href={'/legacy.html' + hash}>Classic site</a>.</p>
    </aside>
  </>;
}

const root = document.getElementById('root');
if (!root) throw new Error('The public integration root is missing.');
createRoot(root).render(<React.StrictMode><Root /></React.StrictMode>);
