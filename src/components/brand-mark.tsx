import { yihuimindConfig } from '@/lib/config';

export function BrandMark({
  className,
  decorative = false,
}: {
  className?: string;
  decorative?: boolean;
}) {
  return (
    <img
      alt={decorative ? '' : yihuimindConfig.brand.name}
      aria-hidden={decorative || undefined}
      className={className}
      height="512"
      src="/icon.svg"
      width="512"
    />
  );
}
