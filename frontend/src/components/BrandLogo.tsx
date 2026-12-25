import { cn } from '../utils/format';
import { useI18n } from '../i18n';

interface BrandLogoProps {
  inverse?: boolean;
  compact?: boolean;
  size?: number;
}

export function BrandLogo({ inverse = false, compact = false, size = 38 }: BrandLogoProps) {
  const { t } = useI18n();
  return (
    <span className={cn('brand', inverse && 'brand--inverse')}>
      <svg
        className="brand__icon"
        width={size}
        height={size}
        viewBox="0 0 40 40"
        fill="none"
        aria-hidden="true"
      >
        <rect
          x="0.5"
          y="0.5"
          width="39"
          height="39"
          rx="11.5"
          fill="#E7F0EB"
          stroke="#D4E4DA"
        />
        <g transform="translate(20,18)">
          <ellipse cx="0" cy="-9" rx="3.2" ry="5.5" fill="#F2C96B" />
          <ellipse cx="0" cy="9" rx="3.2" ry="5.5" fill="#F2C96B" />
          <ellipse cx="-9" cy="0" rx="5.5" ry="3.2" fill="#F2C96B" />
          <ellipse cx="9" cy="0" rx="5.5" ry="3.2" fill="#F2C96B" />
          <ellipse
            cx="-6.3"
            cy="-6.3"
            rx="3.1"
            ry="5.2"
            fill="#E69A50"
            transform="rotate(-45 -6.3 -6.3)"
            opacity="0.88"
          />
          <ellipse
            cx="6.3"
            cy="-6.3"
            rx="3.1"
            ry="5.2"
            fill="#E69A50"
            transform="rotate(45 6.3 -6.3)"
            opacity="0.88"
          />
          <ellipse
            cx="-6.3"
            cy="6.3"
            rx="3.1"
            ry="5.2"
            fill="#E69A50"
            transform="rotate(45 -6.3 6.3)"
            opacity="0.88"
          />
          <ellipse
            cx="6.3"
            cy="6.3"
            rx="3.1"
            ry="5.2"
            fill="#E69A50"
            transform="rotate(-45 6.3 6.3)"
            opacity="0.88"
          />
          <circle cx="0" cy="0" r="5.5" fill="#365848" />
          <circle cx="-1.6" cy="-1.5" r="1.4" fill="#FFFFFF" opacity="0.4" />
        </g>
        <path d="M20 27 L20 35" stroke="#4F7A65" strokeWidth="2.2" strokeLinecap="round" />
        <path d="M20 32 Q12 31 11 26 Q16 26 20 31" fill="#4F7A65" />
        <path d="M20 33 Q28 32 29 27 Q24 27 20 32" fill="#78A382" />
      </svg>
      <span className="brand__text">
        <span className="brand__name">{t.brand.name}</span>
        {!compact ? <span className="brand__sub">{t.brand.english}</span> : null}
      </span>
    </span>
  );
}
