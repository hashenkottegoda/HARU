import Image from "next/image";
import { cn } from "@/lib/utils";

// Rendered sizes in px (ARCHITECTURE §7.1).
const SIZES = { sm: 40, md: 72, lg: 120, xl: 160 } as const;

// Exports from `pnpm icons`, drawn at their own proportions so none is stretched or cropped.
// `size` sets the height; the width follows the image's aspect ratio.
const SOURCES = {
  /** The round badge with "HARU COOKIES" (square). */
  full: { src: "/brand/logo-512.png", width: 512, height: 512 },
  /** The cookie over large "HARU COOKIES" lettering, no badge (portrait): where the name should be read. */
  stacked: { src: "/brand/logo-full-480.png", width: 480, height: 543 },
  /** The cookie mark alone (square): small places, and anywhere "HARU Cookies" is printed beside it. */
  mark: { src: "/brand/mark-256.png", width: 256, height: 256 },
} as const;

type BrandLogoProps = {
  size?: keyof typeof SIZES;
  variant?: keyof typeof SOURCES;
  /** Use when "HARU Cookies" is printed right next to the logo, so screen readers don't hear it twice. */
  decorative?: boolean;
  /** Load immediately (above-the-fold logos such as the login screen). */
  eager?: boolean;
  className?: string;
};

/**
 * The only way to show the HARU logo. Do not add filters or recolour it.
 */
export function BrandLogo({
  size = "md",
  variant = "full",
  decorative = false,
  eager = false,
  className,
}: BrandLogoProps) {
  const source = SOURCES[variant];
  const height = SIZES[size];
  const width = Math.round((height * source.width) / source.height);
  return (
    <Image
      src={source.src}
      width={width}
      height={height}
      alt={decorative ? "" : "HARU Cookies"}
      loading={eager ? "eager" : "lazy"}
      className={cn("shrink-0 object-contain", className)}
      style={{ width, height }}
    />
  );
}
