"use client";

import { Suspense } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { MenuIcon } from "lucide-react";
import { cn } from "@/lib/utils";
import { Sheet, SheetContent, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { NAV_ITEMS } from "./nav-items";

type IsActive = (href: string) => boolean;
const NONE_ACTIVE: IsActive = () => false;

function useIsActive(): IsActive {
  const pathname = usePathname();
  return (href: string) => pathname === href || pathname.startsWith(`${href}/`);
}

// Cache Components : usePathname() doit être sous <Suspense>. Les liens s'affichent tout de suite,
// la mise en évidence de la page courante arrive ensuite.
function withActive(View: (props: { isActive: IsActive; onNavigate?: () => void }) => React.ReactNode) {
  function Active(props: { onNavigate?: () => void }) {
    return <View isActive={useIsActive()} {...props} />;
  }
  return function WithActive(props: { onNavigate?: () => void }) {
    return (
      <Suspense fallback={<View isActive={NONE_ACTIVE} {...props} />}>
        <Active {...props} />
      </Suspense>
    );
  };
}

const NavLinks = withActive(function NavLinksView({ isActive, onNavigate }) {
  return (
    <nav className="flex flex-col gap-0.5">
      {NAV_ITEMS.map(({ href, label, icon: Icon }) => (
        <Link
          key={href}
          href={href}
          onClick={onNavigate}
          className={cn(
            "flex items-center gap-3 rounded-md px-3 py-2 text-sm text-muted-foreground transition-colors hover:bg-accent hover:text-foreground",
            isActive(href) && "bg-accent text-foreground",
          )}
        >
          <Icon className="size-4" />
          {label}
        </Link>
      ))}
    </nav>
  );
});

export function SidebarNav() {
  return (
    <aside className="sticky top-0 hidden h-dvh w-56 shrink-0 flex-col border-r px-3 py-4 md:flex">
      <Link href="/today" className="mb-6 px-3 text-lg font-semibold tracking-tight">
        hapaxio
      </Link>
      <NavLinks />
      <form action="/auth/signout" method="post" className="mt-auto px-3">
        <button type="submit" className="text-xs text-muted-foreground hover:text-foreground">
          Se déconnecter
        </button>
      </form>
    </aside>
  );
}

export function MobileMenu() {
  return (
    <Sheet>
      <SheetTrigger className="md:hidden" aria-label="Menu">
        <MenuIcon className="size-5" />
      </SheetTrigger>
      <SheetContent side="left" className="w-64 p-4">
        <SheetTitle className="mb-4 px-3">hapaxio</SheetTitle>
        <NavLinks />
      </SheetContent>
    </Sheet>
  );
}

export const BottomNav = withActive(function BottomNavView({ isActive }) {
  return (
    <nav className="fixed inset-x-0 bottom-0 z-40 flex border-t bg-background/95 pb-[env(safe-area-inset-bottom)] backdrop-blur md:hidden">
      {NAV_ITEMS.filter((item) => item.mobile).map(({ href, label, icon: Icon }) => (
        <Link
          key={href}
          href={href}
          className={cn(
            "flex flex-1 flex-col items-center gap-1 py-2 text-[11px] text-muted-foreground",
            isActive(href) && "text-foreground",
          )}
        >
          <Icon className="size-5" />
          {label}
        </Link>
      ))}
    </nav>
  );
});
