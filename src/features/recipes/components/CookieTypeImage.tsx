import Image from "next/image";
import { cn } from "@/lib/utils";

/**
 * A cookie type's uploaded photo (D-43), served by the signed-in image route. Decorative: the
 * cookie type's name is always printed next to it. `unoptimized` because the image optimizer
 * would fetch it without the admin's session; uploads are already resized to 1,200 px WebP.
 */
export function CookieTypeImage({
  recipeId,
  image,
  className,
  sizes,
}: {
  recipeId: string;
  image: string;
  className?: string;
  sizes: string;
}) {
  return (
    <div className={cn("relative aspect-4/3 overflow-hidden rounded-lg bg-muted", className)}>
      <Image
        src={`/api/cookie-types/${recipeId}/image?v=${encodeURIComponent(image)}`}
        alt=""
        fill
        sizes={sizes}
        unoptimized
        className="object-cover"
      />
    </div>
  );
}
