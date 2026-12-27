import type { ReactElement } from 'react';
import { UiIcon } from '@/components/ui';

export function FlameIcon({ className }: { className?: string }): ReactElement {
  return (
    <span className={className} aria-hidden="true" style={{ display: 'inline-flex' }}>
      <UiIcon name="flame" size="xs" />
    </span>
  );
}
