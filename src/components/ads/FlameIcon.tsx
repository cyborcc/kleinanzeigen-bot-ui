import type { ReactElement } from 'react';

export function FlameIcon({ className, size = 13 }: { className?: string; size?: number }): ReactElement {
  return (
    <svg className={className} width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path d="M12.9 2.2c.3 2.6-.6 4.2-2 5.9C9.3 9.7 8 11.2 8 13.6c0 1.2.4 2.2 1 3-.1-1.8.8-3 2-4 1.4-1.2 2.4-2.6 2.2-4.6 2.5 1.7 4.8 4.4 4.8 7.9 0 3.9-3.1 7.1-7 7.1s-7-3.2-7-7.1c0-3 1.6-5.2 3.4-7.2 1.6-1.8 3.4-3.7 3.5-6.9z" />
    </svg>
  );
}
