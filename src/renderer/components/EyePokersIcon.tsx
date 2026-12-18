import React from 'react';

interface EyePokersIconProps {
  className?: string;
  active?: boolean;
}

/**
 * Custom "Eye Pokers" icon: a crimson eye with a crisp X crossed over it.
 */
export const EyePokersIcon: React.FC<EyePokersIconProps> = ({
  className = 'h-4 w-4',
  active = true,
}) => {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={[
        className,
        active ? 'text-red-500' : 'text-amber-400/75 opacity-75',
      ].join(' ')}
      aria-hidden="true"
    >
      {/* Eye outline */}
      <path
        d="M2.2 12C4.1 7.9 7.8 5.5 12 5.5C16.2 5.5 19.9 7.9 21.8 12C19.9 16.1 16.2 18.5 12 18.5C7.8 18.5 4.1 16.1 2.2 12Z"
        stroke="currentColor"
        strokeWidth="1.9"
        strokeLinecap="round"
        strokeLinejoin="round"
        fill="currentColor"
        fillOpacity={active ? 0.14 : 0.08}
      />
      {/* Red iris */}
      <circle
        cx="12"
        cy="12"
        r="3.2"
        stroke="currentColor"
        strokeWidth="1.7"
        fill="currentColor"
        fillOpacity={active ? 0.35 : 0.15}
      />
      {/* Bold X over the eye */}
      <path
        d="M5.5 5.5L18.5 18.5M18.5 5.5L5.5 18.5"
        stroke="currentColor"
        strokeWidth="2.3"
        strokeLinecap="round"
      />
    </svg>
  );
};
