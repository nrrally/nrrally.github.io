import { createRoot } from 'react-dom/client';
import App from './App';
import { installAdminTransport } from './api';
import { ADMIN_HOST_CONTRACT, createAdminTransport, type AdminHost } from '../server/browser-admin.cjs';
import './styles.css';

declare global {
  interface Window { NRV2AdminHost?: AdminHost }
}

const root = document.getElementById('root');
if (!root) throw new Error('The v2 administration root is missing.');
const host = window.frameElement && window.parent !== window
  ? window.parent.NRV2AdminHost : undefined;
if (!host) {
  root.textContent = 'Open v2 from the signed-in admin. This page cannot access data or publish by itself.';
} else if (host.contract !== ADMIN_HOST_CONTRACT) {
  root.textContent = 'The v2 workspace and admin versions do not match. Close old admin tabs and reload.';
} else {
  const transport = createAdminTransport(host);
  installAdminTransport(transport.request);
  createRoot(root).render(<App administration={{
    close: publishReview => host.close(transport.hasUnfinished(), publishReview),
    handoff: programmeId => host.handoff(transport.hasUnfinished(), programmeId),
    handoffSeason: seasonId => host.handoffSeason(transport.hasUnfinished(), seasonId),
    openLegacy: (section, sourceId, selectedYear) =>
      host.openLegacy(transport.hasUnfinished(), section, sourceId, selectedYear)
  }} />);
}
