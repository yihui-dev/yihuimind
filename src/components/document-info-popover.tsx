'use client';

import { Popover } from '@base-ui/react/popover';
import { InfoIcon } from '@phosphor-icons/react';
import type { RefObject } from 'react';

import { formatChineseDateTime } from '@/lib/date-format';

export function DocumentInfoPopover({
  format,
  documentType,
  updatedAt,
  portalContainer,
}: {
  format: string;
  documentType: string;
  updatedAt: string;
  portalContainer: RefObject<HTMLElement | null>;
}) {
  return (
    <Popover.Root>
      <Popover.Trigger className="document-info-trigger" aria-label="更多信息" title="更多信息">
        <InfoIcon size={18} weight="bold" aria-hidden="true" />
      </Popover.Trigger>
      <Popover.Portal className="document-info-portal" container={portalContainer}>
        <Popover.Positioner
          className="document-info-positioner"
          sideOffset={8}
          align="end"
          collisionPadding={12}
        >
          <Popover.Popup className="document-info-popup" aria-label="更多信息">
            <dl className="document-info-list">
              <div>
                <dt>格式</dt>
                <dd>{format.toUpperCase()}</dd>
              </div>
              <div>
                <dt>类型</dt>
                <dd>{documentType}</dd>
              </div>
              <div>
                <dt>更新时间</dt>
                <dd>{formatChineseDateTime(updatedAt)}</dd>
              </div>
            </dl>
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  );
}
