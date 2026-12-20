import { useState } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import AdminGuide from './AdminGuide';
import Publication from './Publication';
import { Button } from './ui';
import { installAdminTransport } from './api';
import { ADMIN_HOST_CONTRACT, createAdminTransport, type AdminHost, type PublicationActions } from '../server/browser-admin.cjs';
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
  const administration: NonNullable<Parameters<typeof App>[0]['administration']> = {
    close: () => host.close(transport.hasUnfinished()),
    signOut: () => host.signOut(transport.hasUnfinished()),
    openImport: year => {
      if (transport.hasPendingReview()) throw new Error('Resolve the pending review before opening document import.');
      return host.openImportTool(year, ADMIN_HOST_CONTRACT);
    },
    openIdentity: (year, id) => {
      if (transport.hasPendingReview()) throw new Error('Resolve the pending review before opening identity tools.');
      return host.openIdentityTool(year, id, ADMIN_HOST_CONTRACT);
    },
    openSettings: (year, area) => {
      if (transport.hasPendingReview()) throw new Error('Resolve the pending review before opening settings.');
      return host.openSettingsTool(year, area, ADMIN_HOST_CONTRACT);
    },
    openResultsImport: year => {
      if (transport.hasPendingReview()) throw new Error('Resolve the pending review before opening classification import.');
      return host.openResultsImport(year, ADMIN_HOST_CONTRACT);
    },
    publication: {
      review: () => host.publicationReview(ADMIN_HOST_CONTRACT),
      save: (revision, message) => {
        if (transport.hasPendingReview()) throw new Error('Resolve the pending review before saving.');
        return host.publishReviewed(revision, message, ADMIN_HOST_CONTRACT);
      },
      download: () => host.downloadWorkingBackup(ADMIN_HOST_CONTRACT),
      pdfSeasons: () => host.pdfSeasons(ADMIN_HOST_CONTRACT),
      pdfChoices: (year, mode) => host.publishedPdfChoices(year, mode, ADMIN_HOST_CONTRACT),
      downloadPdf: (year, mode, id) => host.downloadPublishedPdf(year, mode, id, ADMIN_HOST_CONTRACT),
      history: () => host.publicationHistory(ADMIN_HOST_CONTRACT),
      restore: (revision, file) => {
        if (transport.hasPendingReview()) throw new Error('Resolve the pending review before restoring a backup.');
        return host.stageBackupRestore(revision, file, ADMIN_HOST_CONTRACT);
      },
      undo: (revision, id) => {
        if (transport.hasPendingReview()) throw new Error('Resolve the pending review first.');
        return host.stagePublicationUndo(revision, id, ADMIN_HOST_CONTRACT);
      },
      discard: revision => {
        if (transport.hasPendingReview()) throw new Error('Resolve the pending review first.');
        return host.discardReviewed(revision, ADMIN_HOST_CONTRACT);
      }
    }
  };
  const app = <App administration={administration} />;
  createRoot(root).render(host.needsSetup(ADMIN_HOST_CONTRACT) ?
    <FirstSetup host={host} actions={administration.publication} app={app} /> : app);
}

function FirstSetup({ host, actions, app }: { host: AdminHost; actions: PublicationActions; app: React.ReactElement }) {
  const [busy, setBusy] = useState(false);
  const [ready, setReady] = useState(false);
  const [open, setOpen] = useState(false);
  const [guide, setGuide] = useState(false);
  if (open) return app;
  return <main className="app-content stack">
    {guide && <AdminGuide bootstrap onBack={() => setGuide(false)} onNavigate={() => setGuide(false)} />}
    <div hidden={guide}>
      <p>First-time setup: restore a protected backup, inspect the staged data, then publish to initialize the site.</p>
      <div><Button type="button" disabled={busy} onClick={() => setGuide(true)}>Admin guide</Button></div>
      <Publication actions={actions} disabled={busy} onBusy={setBusy}
        refresh={async () => { setReady(!host.needsSetup(ADMIN_HOST_CONTRACT)); }} />
      {ready && <div><Button disabled={busy} onClick={() => setOpen(true)}>Open admin workspace</Button></div>}
    </div>
  </main>;
}
