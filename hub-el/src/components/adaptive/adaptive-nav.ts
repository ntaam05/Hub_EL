"use client";

import { useEffect, useState } from "react";
import { BrainCircuit } from "lucide-react";
import { getAdaptiveFeatureAction } from "@/actions/adaptive/insights";

export const ADAPTIVE_NAV_ITEM = { icon: BrainCircuit, label: "Phân tích học tập", href: "/insights" };

let cached: Promise<boolean> | null = null;

function loadAdaptiveEnabled(): Promise<boolean> {
  if (!cached) {
    cached = getAdaptiveFeatureAction()
      .then((r) => r.adaptive === true)
      .catch(() => {
        cached = null;
        return false;
      });
  }
  return cached;
}

export function useAdaptiveEnabled(): boolean {
  const [enabled, setEnabled] = useState(false);
  useEffect(() => {
    let alive = true;
    loadAdaptiveEnabled().then((v) => {
      if (alive) setEnabled(v);
    });
    return () => {
      alive = false;
    };
  }, []);
  return enabled;
}
