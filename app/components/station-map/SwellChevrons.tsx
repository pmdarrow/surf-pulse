import type { ComponentProps } from "react";

export function SwellChevrons({ deg, ...props }: ComponentProps<"svg"> & { deg: number }) {
  return (
    <svg width={15} height={15} viewBox="-8 -8 16 16" {...props}>
      <g
        transform={`rotate(${deg})`}
        fill="none"
        stroke="currentColor"
        strokeWidth={2.2}
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path d="M-3.4 -1 L0 -6.5 L3.4 -1" />
        <path d="M-3.4 5 L0 -0.5 L3.4 5" />
      </g>
    </svg>
  );
}
