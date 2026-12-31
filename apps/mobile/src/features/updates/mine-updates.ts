export function nativeUpdateUrl(bundle: string | null, manifest: string | undefined) {
  if (bundle !== "com.gruckion.t3code" || !manifest) return null;
  try {
    const url = new URL(manifest);
    if (url.protocol !== "https:" || url.pathname !== "/updates/manifest") return null;
    return url.origin + "/updates/native";
  } catch {
    return null;
  }
}

export function newerNativeRelease(installed: string | null, candidate: unknown) {
  if (!installed || !/^\d+$/.test(installed) || typeof candidate !== "object" || !candidate)
    return null;
  if (
    !("build" in candidate) ||
    typeof candidate.build !== "string" ||
    !/^[1-9]\d{0,9}$/.test(candidate.build) ||
    Number(candidate.build) <= Number(installed) ||
    !("release" in candidate) ||
    typeof candidate.release !== "string" ||
    !/^[a-f0-9-]{36}$/.test(candidate.release)
  )
    return null;
  return candidate.release;
}

export async function requestNativeUpdate(url: string, release?: string) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), release ? 125_000 : 8_000);
  try {
    const response = await fetch(url, {
      method: release ? "POST" : "GET",
      headers: { "x-mine-client": "ios", ...(release ? { "x-mine-release": release } : {}) },
      signal: controller.signal,
    });
    if (!response.ok) throw new Error("Native update unavailable");
    if (release || response.status === 204) return null;
    return (await response.json()) as unknown;
  } finally {
    clearTimeout(timeout);
  }
}
