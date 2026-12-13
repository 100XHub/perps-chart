type IconProps = { size?: number };

function base(size = 18) {
  return {
    width: size,
    height: size,
    viewBox: '0 0 24 24',
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: 1.7,
    strokeLinecap: 'round' as const,
    strokeLinejoin: 'round' as const,
  };
}

export function IconCursor({ size }: IconProps) {
  return (
    <svg {...base(size)}>
      <path d="M5 3.5 18.5 12 11.8 13.4 9.2 20.2 5 3.5Z" />
    </svg>
  );
}

export function IconTrend({ size }: IconProps) {
  return (
    <svg {...base(size)}>
      <path d="M4 17 16 6" />
      <circle cx="4" cy="17" r="1.4" fill="currentColor" stroke="none" />
      <circle cx="16" cy="6" r="1.4" fill="currentColor" stroke="none" />
    </svg>
  );
}

export function IconHLine({ size }: IconProps) {
  return (
    <svg {...base(size)}>
      <path d="M3 12h18" />
      <path d="M18 9.5h3.2v5H18z" fill="currentColor" stroke="none" />
    </svg>
  );
}

export function IconRay({ size }: IconProps) {
  return (
    <svg {...base(size)}>
      <path d="M5 12h14" />
      <path d="M16 9l4 3-4 3" />
      <circle cx="5" cy="12" r="1.4" fill="currentColor" stroke="none" />
    </svg>
  );
}

export function IconRect({ size }: IconProps) {
  return (
    <svg {...base(size)}>
      <rect x="4" y="6" width="16" height="12" rx="1" />
    </svg>
  );
}

export function IconFib({ size }: IconProps) {
  return (
    <svg {...base(size)}>
      <path d="M4 7h16M4 11h16M4 15h16M4 19h16" />
    </svg>
  );
}

export function IconPosition({ size }: IconProps) {
  return (
    <svg {...base(size)}>
      <path d="M4 8h16" stroke="#26a69a" />
      <path d="M4 12h16" />
      <path d="M4 16h16" stroke="#ef5350" />
      <path d="M8 6v12" />
    </svg>
  );
}

export function IconPen({ size }: IconProps) {
  return (
    <svg {...base(size)}>
      <path d="M14.2 4.8 19 9.6l-8.2 8.2L6 19.2l1.4-4.8 6.8-9.6Z" />
      <path d="m13 6.2 4.6 4.6" />
    </svg>
  );
}

export function IconText({ size }: IconProps) {
  return (
    <svg {...base(size)}>
      <path d="M6 6h12M12 6v12" />
    </svg>
  );
}

export function IconMagnet({ size }: IconProps) {
  return (
    <svg {...base(size)}>
      <path d="M7 4v7a5 5 0 0 0 10 0V4" />
      <path d="M7 8H4V4h3M17 8h3V4h-3" />
    </svg>
  );
}

export function IconEye({ size }: IconProps) {
  return (
    <svg {...base(size)}>
      <path d="M2.5 12S6.2 6.5 12 6.5 21.5 12 21.5 12 17.8 17.5 12 17.5 2.5 12 2.5 12Z" />
      <circle cx="12" cy="12" r="2.2" />
    </svg>
  );
}

export function IconEyeOff({ size }: IconProps) {
  return (
    <svg {...base(size)}>
      <path d="M4 5.5 19 18" />
      <path d="M9.2 6.8A9.7 9.7 0 0 1 12 6.5C17.8 6.5 21.5 12 21.5 12a16 16 0 0 1-3.2 3.6" />
      <path d="M6.1 8.2A16 16 0 0 0 2.5 12S6.2 17.5 12 17.5a9 9 0 0 0 2.6-.4" />
    </svg>
  );
}

export function IconTrash({ size }: IconProps) {
  return (
    <svg {...base(size)}>
      <path d="M5 7h14M9 7V5h6v2M8 7l.7 12h6.6L16 7" />
    </svg>
  );
}

export function IconUndo({ size }: IconProps) {
  return (
    <svg {...base(size)}>
      <path d="M8 8H4v4" />
      <path d="M4.5 12a8 8 0 1 0 1.2-4.2L4 8" />
    </svg>
  );
}

export function IconRedo({ size }: IconProps) {
  return (
    <svg {...base(size)}>
      <path d="M16 8h4v4" />
      <path d="M19.5 12a8 8 0 1 1-1.2-4.2L20 8" />
    </svg>
  );
}

export function IconSettings({ size }: IconProps) {
  return (
    <svg {...base(size)}>
      <circle cx="12" cy="12" r="3" />
      <path d="M12 3.5v2.2M12 18.3v2.2M3.5 12h2.2M18.3 12h2.2M6 6l1.6 1.6M16.4 16.4 18 18M18 6l-1.6 1.6M7.6 16.4 6 18" />
    </svg>
  );
}

export function IconSearch({ size }: IconProps) {
  return (
    <svg {...base(size)}>
      <circle cx="11" cy="11" r="6" />
      <path d="m16 16 4 4" />
    </svg>
  );
}
