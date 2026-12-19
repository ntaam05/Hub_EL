import { AzureSpeechPronunciationProvider } from "./azure-speech-provider";
import { PronunciadaPronunciationProvider } from "./pronunciada-provider";
import { PronunciationProvider } from "./types";
import { UnconfiguredPronunciationProvider } from "./unconfigured-provider";

export * from "./types";
export * from "./audio-validation";
export * from "./phonetics";
export * from "./feedback";
export * from "./azure-speech-provider";
export * from "./pronunciada-provider";
export * from "./unconfigured-provider";

const globalForPronunciation = globalThis as unknown as {
  __hubelPronunciationProviderTestOverride?: PronunciationProvider | null;
};

export function setPronunciationProviderForTesting(
  provider: PronunciationProvider | null
): void {
  if (provider === null) {
    delete globalForPronunciation.__hubelPronunciationProviderTestOverride;
    return;
  }
  globalForPronunciation.__hubelPronunciationProviderTestOverride = provider;
}

export function createPronunciationProviderFromEnv(): PronunciationProvider {
  const providerSetting = (
    process.env.PRONUNCIATION_PROVIDER || "azure"
  )
    .trim()
    .toLowerCase();

  if (providerSetting === "none" || providerSetting === "disabled") {
    return new UnconfiguredPronunciationProvider();
  }

  if (providerSetting === "azure" || providerSetting === "azure-speech") {
    const key = process.env.AZURE_SPEECH_KEY?.trim() || "";
    const region = process.env.AZURE_SPEECH_REGION?.trim() || "";
    const timeoutRaw = Number(process.env.AZURE_SPEECH_TIMEOUT_MS || "12000");
    const timeoutMs =
      Number.isFinite(timeoutRaw) && timeoutRaw >= 1000 ? timeoutRaw : 12000;

    if (key && region) {
      return new AzureSpeechPronunciationProvider({
        subscriptionKey: key,
        region,
        timeoutMs,
        sttBaseUrl: process.env.AZURE_SPEECH_STT_ENDPOINT?.trim() || undefined,
        ttsBaseUrl: process.env.AZURE_SPEECH_TTS_ENDPOINT?.trim() || undefined,
      });
    }
  }

  if (providerSetting === "pronunciada") {
    const serverUrl = process.env.PRONUNCIADA_SERVER_URL?.trim() || "";
    const internalToken = process.env.PRONUNCIADA_INTERNAL_TOKEN?.trim() || "";
    const timeoutRaw = Number(process.env.PRONUNCIADA_TIMEOUT_MS || "5000");
    const timeoutMs =
      Number.isFinite(timeoutRaw) && timeoutRaw >= 1000 ? timeoutRaw : 5000;

    if (serverUrl && internalToken) {
      return new PronunciadaPronunciationProvider({
        serverUrl,
        internalToken,
        timeoutMs,
      });
    }
  }

  return new UnconfiguredPronunciationProvider();
}

export function getPronunciationProvider(): PronunciationProvider {
  if (globalForPronunciation.__hubelPronunciationProviderTestOverride) {
    return globalForPronunciation.__hubelPronunciationProviderTestOverride;
  }
  return createPronunciationProviderFromEnv();
}
