import type { TestinyInfo, TestinyStatus } from '@shared/types';

interface Props {
  info: TestinyInfo | null;
  status: TestinyStatus | null;
  running: boolean;
  error: string | null;
  onUpload(): void;
  onOpenSettings(): void;
}

const time = (iso: string) => new Date(iso).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });

/** The Results tab's upload button and the last upload's outcome (the full CLI output is in Logs). */
export function TestinyUpload({ info, status, running, error, onUpload, onOpenSettings }: Props) {
  const uploading = status?.state === 'uploading';
  if (info && !info.ready) {
    return (
      <span className="testiny">
        <span className="muted">Testiny is not set up.</span>{' '}
        <button type="button" className="link" onClick={onOpenSettings}>
          Set up
        </button>
      </span>
    );
  }
  const failed = status?.suites.filter((s) => !s.ok) ?? [];
  return (
    <span className="testiny">
      <button className="button" onClick={onUpload} disabled={!info || running || uploading}>
        {uploading ? 'Uploading…' : 'Upload to Testiny'}
      </button>
      <span className="testiny__status" aria-live="polite">
        {error ? (
          <span className="field-error">{error}</span>
        ) : uploading ? (
          <span className="muted">
            <span className="spin" aria-hidden>
              ◐
            </span>{' '}
            {status.current} → {status.project}
          </span>
        ) : status?.state === 'done' && status.finishedAt ? (
          <span className="ok-text">
            ✓ Uploaded {status.suites.length} suite{status.suites.length === 1 ? '' : 's'} to {status.project} at {time(status.finishedAt)}
          </span>
        ) : status?.state === 'failed' && status.finishedAt ? (
          <span className="field-error" title={failed.map((f) => `${f.suite}: ${f.message}`).join('\n')}>
            ✕ {failed.length} of {status.suites.length} not uploaded ({failed[0]?.suite}: {failed[0]?.message}). See Logs.
          </span>
        ) : null}
      </span>
    </span>
  );
}
