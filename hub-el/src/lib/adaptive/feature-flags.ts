export function isAdaptiveEnabled(): boolean {
  return process.env.FEATURE_ADAPTIVE === "true";
}

export function isOfflineEnabled(): boolean {
  return process.env.FEATURE_OFFLINE === "true";
}
