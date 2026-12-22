import { Sidebar } from "@/components/layout/sidebar";
import { Header } from "@/components/layout/header";
import { MobileNav } from "@/components/layout/mobile-nav";
import { PageTransition } from "@/components/layout/PageTransition";
import { RememberMeGuard } from "@/components/auth/RememberMeGuard";
import { AuthModalProvider } from "@/components/auth/AuthModalContext";

export default function MainLayout({ children }: { children: React.ReactNode }) {
  return (
    <AuthModalProvider>
      <div className="fixed inset-0 md:static flex h-dvh overflow-hidden bg-slate-50 dark:bg-slate-950">
      <RememberMeGuard />
      {/* Sidebar - Cố định bên trái trên Desktop */}
      <Sidebar />

      <div className="flex-1 flex flex-col relative min-w-0 min-h-0 h-full">
        {/* Header - Thanh trên cùng cố định */}
        <Header />

        {/* Vùng nội dung*/}
        <main className="flex-1 min-h-0 overflow-y-auto overflow-x-hidden scroll-smooth relative">
          <PageTransition>{children}</PageTransition>
        </main>
      </div>

      {/* Mobile Nav - Thanh điều hướng dưới cùng cho điện thoại */}
      <MobileNav />
      </div>
    </AuthModalProvider>
  );
}