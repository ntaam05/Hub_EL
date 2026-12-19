"use client";

import React, { useEffect, useRef } from "react";
import { usePathname } from "next/navigation";

export function PageTransition({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const wrapperRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const main = wrapperRef.current?.closest("main");
    if (main) {
      main.scrollTo({ top: 0, behavior: "instant" as ScrollBehavior });
    }
  }, [pathname]);

  return (
    <div key={pathname} ref={wrapperRef} className="page-tab-enter min-h-full w-full">
      {children}
    </div>
  );
}
