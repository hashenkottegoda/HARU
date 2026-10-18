import Image from "next/image";
import { cn } from "@/lib/utils";

// Rendered sizes in px (ARCHITECTURE §7.1).
const SIZES = { sm: 40, md: 72, lg: 120, xl: 160 } as const;

type BrandLogoProps = {
  size?: keyof typeof SIZES;
  /** Use when "HARU Cookies" is printed right next to the logo, so screen readers don't hear it twice. */
  decorative?: boolean;
  /** Load immediately (above-the-fold logos such as the login screen). */
  eager?: boolean;
  className?: string;
};

/**
 * The only way to show the HARU logo. The source is the square, padded export from
 * `pnpm icons`, so it is never stretched or cropped. Do not add filters or recolour it.
 */
export function BrandLogo({
  size = "md",
  decorative = false,
  eager = false,
  className,
}: BrandLogoProps) {
  const px = SIZES[size];
  return (
    <Image
      src="/brand/logo-512.png"
      width={px}
      height={px}
      alt={decorative ? "" : "HARU Cookies"}
      loading={eager ? "eager" : "lazy"}
      className={cn("aspect-square shrink-0 object-contain", className)}
      style={{ width: px, height: px }}
    />
  );
}
