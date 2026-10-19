import * as React from "react";
import { ChevronDown } from "lucide-react";
import { cn } from "cn";

/**
 * A styled native <select>: the platform picker on phones, full keyboard and screen-reader
 * support, and it works before hydration. Same height, border and focus ring as <Input>.
 *
 * `className` styles the outer wrapper, which is the flex/grid item: width classes like
 * `w-28` constrain the wrapper so a sibling input in a flex row keeps its space. The
 * <select> itself always fills the wrapper.
 */
function NativeSelect({ className, children, ...props }: React.ComponentProps<"select">) {
  return (
    <div className={cn("relative w-full min-w-0", className)}>
      <select
        data-slot="native-select"
        className={cn(
          "h-11 w-full min-w-0 appearance-none rounded-lg border border-input bg-card py-2 pr-10 pl-3 text-base transition-colors outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring disabled:cursor-not-allowed disabled:bg-muted disabled:opacity-50 aria-invalid:border-destructive aria-invalid:ring-3 aria-invalid:ring-destructive/20 aria-invalid:focus-visible:border-ring aria-invalid:focus-visible:ring-ring",
        )}
        {...props}
      >
        {children}
      </select>
      <ChevronDown
        aria-hidden="true"
        className="pointer-events-none absolute top-1/2 right-3 size-5 -translate-y-1/2 text-muted-foreground"
      />
    </div>
  );
}

export { NativeSelect };
