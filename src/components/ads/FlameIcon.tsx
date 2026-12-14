import type { ReactElement } from 'react';
import { UiIcon } from '@/components/ui';

export function FlameIcon({ className, size = 13 }: { className?: string; size?: number }): ReactElement {
  return (
    <span className={className} aria-hidden="true" style={{ display: 'inline-flex' }}>
      <UiIcon name="flame" size={size} />
    </span>
  );
}
