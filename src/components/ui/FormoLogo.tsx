type FormoLogoProps = {
  variant?: "lockup" | "symbol" | "small";
  className?: string;
  decorative?: boolean;
};

/** Pass a height utility. Use the wider-cut small symbol below 32px. */
export function FormoLogo({
  variant = "lockup",
  className = "h-8",
  decorative = false,
}: FormoLogoProps) {
  return (
    <span
      role={decorative ? undefined : "img"}
      aria-label={decorative ? undefined : "Formo"}
      aria-hidden={decorative || undefined}
      className={`formo-logo formo-${variant} ${className}`}
    />
  );
}
