"use client";

import { useEffect, useRef } from "react";
import { signOut, useSession } from "next-auth/react";
import {
  clearActiveTabSession,
  markActiveTabSession,
  shouldAutoRestoreSession,
} from "@/lib/remember-me";

export function RememberMeGuard() {
  const { status } = useSession();
  const signingOutRef = useRef(false);

  useEffect(() => {
    if (status === "authenticated") {
      if (!shouldAutoRestoreSession()) {
        if (!signingOutRef.current) {
          signingOutRef.current = true;
          clearActiveTabSession();
          signOut({ callbackUrl: "/login" });
        }
      } else {
        markActiveTabSession();
      }
    } else if (status === "unauthenticated") {
      signingOutRef.current = false;
      clearActiveTabSession();
    }
  }, [status]);

  return null;
}
