import { Suspense, type ReactNode } from "react";
import { BottomNav, MobileMenu, SidebarNav } from "@/components/shell/app-nav";
import { NotificationsBell } from "@/components/shell/notifications-bell";
import { Skeleton } from "@/components/ui/skeleton";

function PageFallback() {
  return (
    <div className="space-y-4">
      <Skeleton className="h-8 w-48" />
      <Skeleton className="h-32 w-full" />
      <Skeleton className="h-32 w-full" />
    </div>
  );
}

export default function AppLayout({ children }: { children: ReactNode }) {
  return (
    <div className="flex min-h-dvh">
      <SidebarNav />
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex h-14 items-center gap-3 border-b bg-background/95 px-4 backdrop-blur md:px-8">
          <MobileMenu />
          <span className="font-semibold md:hidden">hapaxio</span>
          <div className="ml-auto">
            <NotificationsBell />
          </div>
        </header>
        <main className="mx-auto w-full max-w-6xl flex-1 px-4 pt-6 pb-24 md:px-8 md:pb-10">
          {/* Cache Components : les pages lisent les cookies (session), donc rendu dynamique sous Suspense. */}
          <Suspense fallback={<PageFallback />}>{children}</Suspense>
        </main>
      </div>
      <BottomNav />
    </div>
  );
}
