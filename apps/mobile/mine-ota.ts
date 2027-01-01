import type { ExpoConfig } from "expo/config";

// Only the separately signed iPhone build uses the Mac's private feed.
export function withMineUpdates(config: ExpoConfig): ExpoConfig {
  const url = process.env.T3CODE_MINE_OTA_URL;
  if (!url || !/^https:\/\/[a-z0-9.-]+\.ts\.net:\d+\/updates\/manifest$/.test(url)) {
    throw new Error("Expected the private T3 Code Mine update URL");
  }
  const { owner: _owner, ...mine } = config;
  const { projectId: _projectId, ...local } = config.extra?.eas ?? {};
  return {
    ...mine,
    ios: {
      ...mine.ios,
      infoPlist: {
        ...mine.ios?.infoPlist,
        // Siri listens for the app name. This build has its own display name.
        INAlternativeAppNames: [
          {
            INAlternativeAppName: "T3 Code",
            INAlternativeAppNamePronunciationHint: "tee three code",
          },
        ],
        UIBackgroundModes: [
          ...new Set([...(mine.ios?.infoPlist?.UIBackgroundModes ?? []), "voip"]),
        ],
      },
    },
    plugins: [
      ...(mine.plugins ?? []),
      "./plugins/withMineShowWorkIcon.cjs",
      "./plugins/withMineSiriCall.cjs",
    ],
    extra: { ...mine.extra, eas: local },
    updates: {
      ...mine.updates,
      enabled: true,
      url,
      codeSigningCertificate: "./mine-ota.pem",
      codeSigningMetadata: { keyid: "main", alg: "rsa-v1_5-sha256" },
    },
  };
}
