import Link from "next/link";
import type { ReactNode } from "react";
import { BrandLogo } from "@/components/brand/BrandLogo";
import { CurrentSectionTitle } from "./CurrentSectionTitle";
import { NavDrawer } from "./NavDrawer";
import { NavList } from "./NavList";
import { QUICK_ACTIONS } from "./nav-items";

/**
 * Responsive admin shell (ARCHITECTURE §7.4):
 * - < 768 px: top bar with a drawer, plus a sticky quick-action bar at the bottom.
 * - 768–1023 px: icon rail; the drawer gives the full labels on demand.
 * - ≥ 1024 px: persistent sidebar.
 *
 * `account` (who is signed in + sign out) sits at the foot of the sidebar and of the drawer.
 */
export function AppShell({ children, account }: { children: ReactNode; account: ReactNode }) {
  return (
    <div className="flex min-h-dvh">
      <a
        href="#main-content"
        className="sr-only z-50 rounded-lg bg-primary px-4 py-3 font-semibold text-primary-foreground focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:px-4 focus:py-3"
      >
        Skip to content
      </a>

      {/* Laptop and desktop sidebar */}
      <nav
        aria-label="Main"
        className="sticky top-0 hidden h-dvh w-64 shrink-0 flex-col gap-6 overflow-y-auto border-r bg-card px-4 py-6 lg:flex print:hidden"
      >
        <Link href="/" className="flex items-center gap-3 rounded-lg px-2 py-1">
          <BrandLogo variant="mark" size="sm" decorative eager />
          <span className="font-heading text-xl font-semibold">HARU Cookies</span>
        </Link>
        <NavList />
        <div className="mt-auto">{account}</div>
      </nav>

      {/* Tablet icon rail */}
      <nav
        aria-label="Main"
        className="sticky top-0 hidden h-dvh w-20 shrink-0 flex-col items-center gap-4 overflow-y-auto border-r bg-card py-4 md:flex lg:hidden print:hidden"
      >
        <Link
          href="/"
          aria-label="HARU Cookies, dashboard"
          className="flex size-12 items-center justify-center rounded-full"
        >
          <BrandLogo variant="mark" size="sm" decorative eager />
        </Link>
        <NavDrawer triggerLabel="Expand menu" footer={account} />
        <NavList variant="rail" />
      </nav>

      <div className="flex min-w-0 flex-1 flex-col">
        {/* Phone top bar */}
        <header className="sticky top-0 z-40 flex h-16 items-center gap-2 border-b bg-card px-2 md:hidden print:hidden">
          <NavDrawer footer={account} />
          <BrandLogo variant="mark" size="sm" eager />
          <p className="min-w-0 truncate font-heading text-lg font-semibold">
            <CurrentSectionTitle />
          </p>
        </header>

        <main
          id="main-content"
          tabIndex={-1}
          className="mx-auto w-full max-w-screen-2xl min-w-0 flex-1 px-4 pt-6 pb-28 outline-none md:px-6 md:pb-10 lg:px-8 print:max-w-none print:p-0"
        >
          {children}
        </main>
      </div>

      {/* Phone quick actions */}
      <nav
        aria-label="Quick actions"
        className="fixed inset-x-0 bottom-0 z-40 border-t bg-card pb-[env(safe-area-inset-bottom)] md:hidden print:hidden"
      >
        <ul className="grid grid-cols-3">
          {QUICK_ACTIONS.map(({ href, label, icon: Icon }) => (
            <li key={label}>
              <Link
                href={href}
                className="flex min-h-14 flex-col items-center justify-center gap-0.5 px-1 text-sm font-semibold hover:bg-muted"
              >
                <Icon aria-hidden="true" className="size-5" />
                <span className="truncate">{label}</span>
              </Link>
            </li>
          ))}
        </ul>
      </nav>
    </div>
  );
}
