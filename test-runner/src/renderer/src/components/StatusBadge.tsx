import type { SuiteStatus } from '@shared/types';

const LABEL: Record<SuiteStatus, { icon: string; text: string }> = {
  idle: { icon: '○', text: 'Idle' },
  queued: { icon: '…', text: 'Queued' },
  running: { icon: '◐', text: 'Running' },
  passed: { icon: '✓', text: 'Passed' },
  failed: { icon: '✕', text: 'Failed' },
  error: { icon: '!', text: 'Error' },
  cancelled: { icon: '■', text: 'Cancelled' },
};

/** Status always carries an icon and a word, never colour alone. */
export function StatusBadge({ status }: { status: SuiteStatus }) {
  const { icon, text } = LABEL[status];
  return (
    <span className={`badge badge--${status}`}>
      <span aria-hidden className={status === 'running' ? 'spin' : undefined}>
        {icon}
      </span>
      {text}
    </span>
  );
}
