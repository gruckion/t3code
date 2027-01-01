import { describe, expect, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import { vi } from "vite-plus/test";

vi.mock("react-native", () => ({
  Platform: { OS: "ios" },
}));

vi.mock("expo-secure-store", () => ({
  deleteItemAsync: vi.fn(),
  getItemAsync: vi.fn(),
  setItemAsync: vi.fn(),
}));

import { DpopConnectionCredential } from "@t3tools/client-runtime/connection";
import {
  CONNECTION_CATALOG_KEY,
  LEGACY_CONNECTIONS_KEY,
  make,
  readCallbackConnection,
} from "./catalog-store";
import * as MobileSecureStorage from "../persistence/mobile-secure-storage";

function makeStorage(initial: Readonly<Record<string, string>>) {
  const values = new Map(Object.entries(initial));
  const deleted: Array<string> = [];
  const access = new Map<string, string | undefined>();
  const storage = MobileSecureStorage.MobileSecureStorage.of({
    getItem: (key) => Effect.sync(() => values.get(key) ?? null),
    setItem: (key, value, policy) =>
      Effect.sync(() => {
        values.set(key, value);
        access.set(key, policy);
      }),
    removeItem: (key) =>
      Effect.sync(() => {
        deleted.push(key);
        values.delete(key);
      }),
  });
  return { deleted, storage, values, access };
}

describe("mobile connection catalog storage", () => {
  it.effect("falls back to valid legacy data when the current catalog is corrupt", () =>
    Effect.gen(function* () {
      const memory = makeStorage({
        [CONNECTION_CATALOG_KEY]: "{not-json",
        [LEGACY_CONNECTIONS_KEY]: JSON.stringify({
          connections: [
            {
              environmentId: "legacy-environment",
              environmentLabel: "Legacy",
              pairingUrl: "https://legacy.example.test/pair",
              displayUrl: "https://legacy.example.test",
              httpBaseUrl: "https://legacy.example.test",
              wsBaseUrl: "wss://legacy.example.test",
              bearerToken: "legacy-token",
              authenticationMethod: "bearer",
            },
          ],
        }),
      });
      const catalog = yield* make().pipe(
        Effect.provideService(MobileSecureStorage.MobileSecureStorage, memory.storage),
      );

      expect((yield* catalog.read).targets).toHaveLength(1);
      expect(memory.deleted).toEqual([CONNECTION_CATALOG_KEY, LEGACY_CONNECTIONS_KEY]);

      yield* catalog.update((document) => document);
      expect(memory.values.has(CONNECTION_CATALOG_KEY)).toBe(true);
      expect(memory.values.has(LEGACY_CONNECTIONS_KEY)).toBe(false);

      // Upgrade an existing installation in place, with the same pairing and device.
      const raw = memory.values.get(CONNECTION_CATALOG_KEY)!;
      const copy = makeStorage({ [CONNECTION_CATALOG_KEY]: raw });
      vi.stubEnv("EXPO_PUBLIC_MINE_CALLBACK_ENVIRONMENT_ID", "legacy-environment");
      try {
        const next = yield* make().pipe(
          Effect.provideService(MobileSecureStorage.MobileSecureStorage, copy.storage),
        );
        const saved = yield* next.read;
        expect(copy.access.get(CONNECTION_CATALOG_KEY)).toBe("callback");
        expect(copy.values.get(CONNECTION_CATALOG_KEY)).toBe(raw);
        const key = MobileSecureStorage.DPOP_PROOF_KEY_STORAGE_KEY;
        copy.values.set(key, "stored-proof");
        const read = readCallbackConnection().pipe(
          Effect.provideService(MobileSecureStorage.MobileSecureStorage, copy.storage),
        );
        expect((yield* read)?.httpAuthorization?._tag).toBe("Bearer");
        yield* next.update(() => ({
          ...saved,
          credentials: [
            {
              ...saved.credentials[0]!,
              credential: new DpopConnectionCredential({
                accessToken: "paired",
                expiresAtEpochMs: 123456,
              }),
            },
          ],
        }));
        expect((yield* read)?.httpAuthorization).toMatchObject({
          _tag: "Dpop",
          accessToken: "paired",
          directConnection: { storedTokenOnly: true },
        });
        expect(copy.access.get(key)).toBe("callback");
        expect(copy.values.get(key)).toBe("stored-proof");
        expect(copy.deleted).toEqual([]);
        yield* next.update(() => ({
          ...saved,
          credentials: [...saved.credentials, { ...saved.credentials[0]!, connectionId: "other" }],
        }));
        expect(copy.access.get(CONNECTION_CATALOG_KEY)).toBe("unlocked");
        expect(copy.access.get(key)).toBe("unlocked");
        expect(yield* read).toBeNull();
      } finally {
        vi.unstubAllEnvs();
      }
    }),
  );
});
