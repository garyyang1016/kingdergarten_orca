/** Inline Warm Nordic SVG Storybook Illustrations (zero external CDN assets) */

export function HeroForestIllustration() {
  return (
    <svg
      viewBox="0 0 600 390"
      width="100%"
      role="img"
      aria-label="向日葵森林幼兒園陽光草坡與木屋插畫"
      style={{ display: 'block', background: 'linear-gradient(180deg,#D7EBF3 0%,#ECF4E9 65%,#E5F0DC 100%)' }}
    >
      {/* Sun */}
      <circle cx="486" cy="78" r="44" fill="#F2C96B" opacity="0.32" />
      <circle cx="486" cy="78" r="28" fill="#F2C96B" />
      {/* Soft clouds */}
      <g fill="#FFFFFF" opacity="0.86">
        <ellipse cx="122" cy="84" rx="44" ry="18" />
        <ellipse cx="152" cy="78" rx="30" ry="18" />
        <ellipse cx="96" cy="88" rx="22" ry="12" />
        <ellipse cx="348" cy="68" rx="34" ry="14" />
        <ellipse cx="372" cy="62" rx="22" ry="14" />
      </g>
      {/* Far hills */}
      <path d="M0 245 Q130 165 290 225 Q430 170 600 220 L600 390 L0 390 Z" fill="#B5D3AE" />
      <path d="M0 278 Q190 218 370 270 Q495 235 600 262 L600 390 L0 390 Z" fill="#8FB98D" />
      {/* Cozy Nordic schoolhouse */}
      <g transform="translate(150,152)">
        <rect x="28" y="60" width="184" height="96" rx="8" fill="#FFFDF8" stroke="#DECBB1" strokeWidth="2" />
        <polygon points="10,66 120,8 230,66" fill="#E69A50" />
        <polygon points="28,66 120,18 212,66" fill="#F0AA62" opacity="0.55" />
        <rect x="102" y="96" width="36" height="60" rx="18" fill="#4F7A65" />
        <circle cx="130" cy="128" r="2.8" fill="#F2C96B" />
        <rect x="48" y="88" width="36" height="36" rx="8" fill="#D7EBF3" stroke="#DECBB1" strokeWidth="3" />
        <rect x="156" y="88" width="36" height="36" rx="8" fill="#D7EBF3" stroke="#DECBB1" strokeWidth="3" />
        <circle cx="120" cy="48" r="10" fill="#F2C96B" />
        <circle cx="120" cy="48" r="4.5" fill="#365848" />
      </g>
      {/* Trees */}
      <g>
        <rect x="76" y="232" width="12" height="58" rx="4" fill="#8C6B4E" />
        <circle cx="82" cy="212" r="36" fill="#4F7A65" />
        <circle cx="62" cy="226" r="24" fill="#6F9B7B" />
        <rect x="466" y="220" width="14" height="68" rx="5" fill="#8C6B4E" />
        <circle cx="473" cy="198" r="42" fill="#3D6B55" />
        <circle cx="498" cy="216" r="26" fill="#6F9B7B" />
        <rect x="528" y="250" width="10" height="40" rx="4" fill="#8C6B4E" />
        <circle cx="533" cy="236" r="26" fill="#78A382" />
      </g>
      {/* Foreground meadow */}
      <path d="M0 306 Q160 278 330 308 Q480 286 600 304 L600 390 L0 390 Z" fill="#6E9A74" />
      {/* Path */}
      <path d="M250 308 Q265 344 236 390 L328 390 Q312 344 290 308 Z" fill="#F0E1C8" />
      {/* Sunflowers */}
      {[
        { x: 120, y: 318, s: 1.0 },
        { x: 146, y: 330, s: 0.8 },
        { x: 422, y: 316, s: 0.95 },
        { x: 448, y: 332, s: 0.72 },
      ].map((f, idx) => (
        <g key={idx} transform={`translate(${f.x},${f.y}) scale(${f.s})`}>
          <path d="M0 0 L0 26" stroke="#365848" strokeWidth="3" strokeLinecap="round" />
          <ellipse cx="-8" cy="14" rx="7" ry="3.5" fill="#4F7A65" transform="rotate(-25 -8 14)" />
          <circle cx="0" cy="-2" r="10" fill="#F2C96B" />
          <circle cx="0" cy="-2" r="4.5" fill="#365848" />
        </g>
      ))}
    </svg>
  );
}

export function FacilityIllustration({ zone }: { zone: string }) {
  if (zone === 'outdoor' || zone === 'garden') {
    return (
      <svg viewBox="0 0 360 190" width="100%" aria-hidden="true" style={{ borderRadius: 12 }}>
        <rect width="360" height="190" fill="#D7EBF3" />
        <circle cx="298" cy="44" r="24" fill="#F2C96B" />
        <path d="M0 124 Q110 88 220 124 Q305 98 360 120 L360 190 L0 190 Z" fill="#A3C79E" />
        <path d="M0 152 Q180 132 360 154 L360 190 L0 190 Z" fill="#7CA77F" />
        <rect x="74" y="76" width="12" height="74" rx="4" fill="#B5895A" />
        <rect x="150" y="76" width="12" height="74" rx="4" fill="#B5895A" />
        <rect x="68" y="98" width="100" height="12" rx="4" fill="#C99E6E" />
        <polygon points="62,80 118,44 174,80" fill="#E69A50" />
        <path d="M162 106 Q208 108 232 158 L216 158 Q198 122 162 118 Z" fill="#F2C96B" />
        <circle cx="288" cy="112" r="28" fill="#4F7A65" />
        <rect x="283" y="128" width="10" height="30" rx="3" fill="#8C6B4E" />
        <rect x="240" y="150" width="84" height="20" rx="10" fill="#F0E1C6" />
      </svg>
    );
  }
  if (zone === 'library') {
    return (
      <svg viewBox="0 0 360 190" width="100%" aria-hidden="true" style={{ borderRadius: 12 }}>
        <rect width="360" height="190" fill="#FFF9E8" />
        <rect x="0" y="142" width="360" height="48" fill="#EEDCC1" />
        <rect x="44" y="34" width="144" height="114" rx="8" fill="#D5B893" />
        {[48, 84, 120].map((y) => (
          <rect key={y} x="54" y={y} width="124" height="24" rx="3" fill="#FFFDF8" />
        ))}
        {[
          { x: 60, c: '#4F7A65' },
          { x: 74, c: '#E69A50' },
          { x: 88, c: '#4A7FA5' },
          { x: 106, c: '#F2C96B' },
          { x: 122, c: '#C85E4B' },
          { x: 142, c: '#78A382' },
        ].map((b) => (
          <rect key={b.x} x={b.x} y="51" width="10" height="21" rx="2" fill={b.c} />
        ))}
        <circle cx="268" cy="136" r="34" fill="#E7F0EB" stroke="#4F7A65" strokeWidth="2" />
        <circle cx="290" cy="144" r="24" fill="#FDF1E3" stroke="#E69A50" strokeWidth="2" />
      </svg>
    );
  }
  if (zone === 'montessori') {
    return (
      <svg viewBox="0 0 360 190" width="100%" aria-hidden="true" style={{ borderRadius: 12 }}>
        <rect width="360" height="190" fill="#F4EFE6" />
        <rect x="0" y="138" width="360" height="52" fill="#E4D2B7" />
        <rect x="64" y="114" width="232" height="24" rx="6" fill="#C99E6E" />
        <circle cx="110" cy="96" r="18" fill="#E69A50" />
        <rect x="148" y="64" width="24" height="50" rx="5" fill="#4F7A65" />
        <rect x="178" y="76" width="24" height="38" rx="5" fill="#F2C96B" />
        <rect x="208" y="88" width="24" height="26" rx="5" fill="#4A7FA5" />
        <polygon points="246,114 268,66 290,114" fill="#C85E4B" />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 360 190" width="100%" aria-hidden="true" style={{ borderRadius: 12 }}>
      <rect width="360" height="190" fill="#EDF4EE" />
      <rect x="40" y="34" width="104" height="84" rx="10" fill="#D7EBF3" stroke="#CBB698" strokeWidth="5" />
      <rect x="0" y="138" width="360" height="52" fill="#E7D6BC" />
      <rect x="178" y="84" width="136" height="58" rx="8" fill="#D8B992" />
      <rect x="190" y="96" width="112" height="18" rx="4" fill="#FBF8F3" />
      <circle cx="92" cy="134" r="22" fill="#E69A50" opacity="0.85" />
      <circle cx="136" cy="142" r="18" fill="#4F7A65" opacity="0.85" />
      <rect x="220" y="54" width="44" height="30" rx="6" fill="#F2C96B" />
    </svg>
  );
}

export function AvatarPlaceholder({ name, tone = 'sage' }: { name: string; tone?: 'sage' | 'apricot' | 'info' | 'honey' }) {
  const palette = {
    sage: { bg: '#E7F0EB', fg: '#365848' },
    apricot: { bg: '#FDF1E3', fg: '#B86E29' },
    info: { bg: '#E6F0F7', fg: '#4A7FA5' },
    honey: { bg: '#FCF5DF', fg: '#A87718' },
  }[tone];
  const label = (name || '?').trim().slice(-1);
  return (
    <span
      aria-hidden="true"
      style={{
        width: 48,
        height: 48,
        borderRadius: '50%',
        background: palette.bg,
        color: palette.fg,
        border: '1px solid var(--color-border)',
        display: 'inline-flex',
        alignItems: 'center',
        justifyContent: 'center',
        fontWeight: 700,
        fontSize: 18,
        flexShrink: 0,
      }}
    >
      {label}
    </span>
  );
}
