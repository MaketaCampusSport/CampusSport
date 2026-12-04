import type { FailedTest, SuiteId } from '@shared/types';
import { ansiToHtml } from '../logStore';

interface Props {
  failures: (FailedTest & { suite: SuiteId })[];
  label(id: SuiteId): string;
}

export function FailureList({ failures, label }: Props) {
  if (!failures.length) return <p className="muted pad">✓ Nothing failed.</p>;
  return (
    <ul className="failures">
      {failures.map((f, i) => (
        <li key={`${f.suite}:${f.file}:${i}`}>
          <details open={failures.length <= 3}>
            <summary>
              <span className="failures__icon" aria-hidden>
                ✕
              </span>
              <span className="failures__title">
                {f.ancestors.length > 0 && <span className="muted">{f.ancestors.join(' › ')} › </span>}
                {f.title}
              </span>
              <span className="failures__where">
                {label(f.suite)} · <code>{f.file}</code>
              </span>
            </summary>
            {/* ansi_up escapes the text; it only adds colour spans. */}
            <pre className="ansi failures__message" dangerouslySetInnerHTML={{ __html: ansiToHtml(f.messages.join('\n\n')) }} />
          </details>
        </li>
      ))}
    </ul>
  );
}
