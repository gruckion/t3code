import {
  ConnectionCatalogDocument,
  type ConnectionCatalogDocument as ConnectionCatalogDocumentType,
  EMPTY_CONNECTION_CATALOG_DOCUMENT,
} from "@t3tools/client-runtime/platform";
import {
  ConnectionTransientError,
  type PreparedConnection,
} from "@t3tools/client-runtime/connection";
import * as Effect from "effect/Effect";
import { msg } from "gt-react-native";
import * as Option from "effect/Option";
import * as Ref from "effect/Ref";
import * as Schema from "effect/Schema";
import * as Semaphore from "effect/Semaphore";

import { translatableDetail } from "@t3tools/client-runtime/errors";
import * as MobileSecureStorage from "../persistence/mobile-secure-storage";
import { migrateLegacyConnectionCatalog } from "./migration";

export const CONNECTION_CATALOG_KEY = "t3code.connection-catalog.v1";
export const LEGACY_CONNECTIONS_KEY = "t3code.connections";

const CATALOG_ERROR_MESSAGES = {
  decode: ({ cause }: { cause: string }) =>
    msg`Could not decode the local connection catalog: ${{ cause }}`,
  encode: ({ cause }: { cause: string }) =>
    msg`Could not encode the local connection catalog: ${{ cause }}`,
  load: ({ cause }: { cause: string }) =>
    msg`Could not load the local connection catalog: ${{ cause }}`,
  save: ({ cause }: { cause: string }) =>
    msg`Could not save the local connection catalog: ${{ cause }}`,
  delete: ({ cause }: { cause: string }) =>
    msg`Could not delete the local connection catalog: ${{ cause }}`,
  migrate: ({ cause }: { cause: string }) =>
    msg`Could not migrate the local connection catalog: ${{ cause }}`,
};

function catalogError(operation: keyof typeof CATALOG_ERROR_MESSAGES, cause: unknown) {
  return new ConnectionTransientError({
    reason: "remote-unavailable",
    ...translatableDetail(CATALOG_ERROR_MESSAGES[operation]({ cause: String(cause) })),
  });
}

const ConnectionCatalogDocumentJson = Schema.fromJsonString(ConnectionCatalogDocument);
const decodeConnectionCatalogDocument = Schema.decodeEffect(ConnectionCatalogDocumentJson);
const encodeConnectionCatalogDocument = Schema.encodeEffect(ConnectionCatalogDocumentJson);

const decodeCatalog = Effect.fn("mobile.connectionStorage.decodeCatalog")(function* (raw: string) {
  return yield* decodeConnectionCatalogDocument(raw).pipe(
    Effect.mapError((cause) => catalogError("decode", cause)),
  );
});

const encodeCatalog = Effect.fn("mobile.connectionStorage.encodeCatalog")(function* (
  catalog: ConnectionCatalogDocumentType,
) {
  return yield* encodeConnectionCatalogDocument(catalog).pipe(
    Effect.mapError((cause) => catalogError("encode", cause)),
  );
});

interface CatalogStore {
  readonly read: Effect.Effect<ConnectionCatalogDocumentType, ConnectionTransientError>;
  readonly update: (
    transform: (catalog: ConnectionCatalogDocumentType) => ConnectionCatalogDocumentType,
  ) => Effect.Effect<void, ConnectionTransientError>;
}

// Only the paired callback host may be restored while locked. The catalog is one Keychain
// item, so adding any other credentials must explicitly restore unlock-only protection.
const catalogAccess = (catalog: ConnectionCatalogDocumentType) => {
  const host = MobileSecureStorage.callbackEnvironmentId();
  if (!host) return undefined;
  const [target] = catalog.targets;
  return catalog.targets.length === 1 &&
    catalog.credentials.length === 1 &&
    catalog.profiles.length === 1 &&
    target?._tag === "BearerConnectionTarget" &&
    target.environmentId === host &&
    !catalog.disabledEnvironmentIds.includes(target.environmentId) &&
    catalog.remoteDpopTokens.length === 0 &&
    catalog.profiles.every(
      (profile) =>
        profile._tag === "BearerConnectionProfile" &&
        !profile.authorization &&
        !profile.pairedOver &&
        profile.environmentId === host &&
        profile.connectionId === target.connectionId,
    ) &&
    catalog.credentials.every((entry) => entry.connectionId === target.connectionId)
    ? "callback"
    : "unlocked";
};

// Read only the existing direct pairing. Normal catalog initialization can migrate or repair
// storage, neither of which is safe while iOS has protected the rest of the app.
export const readCallbackConnection = Effect.fn("mobile.readCallbackConnection")(function* () {
  const storage = yield* MobileSecureStorage.MobileSecureStorage;
  const raw = yield* storage.getItem(CONNECTION_CATALOG_KEY);
  if (!raw) return null;
  const catalog = yield* decodeCatalog(raw);
  if (catalogAccess(catalog) !== "callback") return null;
  const [target] = catalog.targets;
  const [profile] = catalog.profiles;
  const credential = catalog.credentials[0]?.credential;
  if (
    target?._tag !== "BearerConnectionTarget" ||
    profile?._tag !== "BearerConnectionProfile" ||
    !credential
  )
    return null;
  return {
    target,
    environmentId: target.environmentId,
    label: target.label,
    httpBaseUrl: profile.httpBaseUrl,
    socketUrl: profile.wsBaseUrl,
    httpAuthorization:
      credential._tag === "BearerConnectionCredential"
        ? { _tag: "Bearer", token: credential.token }
        : {
            _tag: "Dpop",
            accessToken: credential.accessToken,
            expiresAtEpochMs: credential.expiresAtEpochMs,
            directConnection: {
              connectionId: target.connectionId,
              httpBaseUrl: profile.httpBaseUrl,
              storedTokenOnly: true,
            },
          },
  } satisfies PreparedConnection;
});

export const make = Effect.fn("mobile.connectionStorage.makeCatalogStore")(function* () {
  const storage = yield* MobileSecureStorage.MobileSecureStorage;
  const getItem = (key: string) =>
    storage.getItem(key).pipe(Effect.mapError((cause) => catalogError("load", cause)));
  const save = Effect.fn("mobile.connectionStorage.saveCatalog")(
    function* (catalog: ConnectionCatalogDocumentType, raw: string) {
      const access = catalogAccess(catalog);
      if (access) {
        // The paired token is unusable without its proof key. Restore unlock-only access
        // before committing any additional credentials, without changing the key itself.
        const key = MobileSecureStorage.DPOP_PROOF_KEY_STORAGE_KEY;
        const existing = yield* storage.getItem(key);
        if (existing) {
          const direct = catalog.credentials[0]?.credential._tag === "DpopConnectionCredential";
          yield* storage.setItem(key, existing, direct ? access : "unlocked");
        }
      }
      yield* storage.setItem(CONNECTION_CATALOG_KEY, raw, access);
    },
    Effect.mapError((cause) => catalogError("save", cause)),
  );
  const deleteItem = (key: string) =>
    storage.removeItem(key).pipe(Effect.mapError((cause) => catalogError("delete", cause)));
  const state = yield* Ref.make<Option.Option<ConnectionCatalogDocumentType>>(Option.none());
  const lock = yield* Semaphore.make(1);

  const loadLegacyCatalog = Effect.fn("mobile.connectionStorage.loadLegacyCatalog")(function* () {
    const legacyRaw = yield* getItem(LEGACY_CONNECTIONS_KEY);
    const catalog =
      legacyRaw === null || legacyRaw.trim() === ""
        ? EMPTY_CONNECTION_CATALOG_DOCUMENT
        : yield* migrateLegacyConnectionCatalog(legacyRaw).pipe(
            Effect.mapError((cause) => catalogError("migrate", cause)),
            Effect.catch((error) =>
              Effect.logWarning("Discarding corrupt legacy mobile connections", error).pipe(
                Effect.as(EMPTY_CONNECTION_CATALOG_DOCUMENT),
              ),
            ),
          );
    if (legacyRaw !== null && legacyRaw.trim() !== "") {
      const encoded = yield* encodeCatalog(catalog);
      yield* save(catalog, encoded);
      yield* deleteItem(LEGACY_CONNECTIONS_KEY);
    }
    return catalog;
  });

  const loadUnlocked = Effect.fn("mobile.connectionStorage.loadCatalog")(function* () {
    const cached = yield* Ref.get(state);
    if (Option.isSome(cached)) {
      return cached.value;
    }
    const raw = yield* getItem(CONNECTION_CATALOG_KEY);
    let catalog: ConnectionCatalogDocumentType;
    if (raw !== null && raw.trim() !== "") {
      catalog = yield* decodeCatalog(raw).pipe(
        // Refresh accessibility under the catalog lock, without changing the stored value.
        Effect.tap((saved) =>
          catalogAccess(saved) === "callback" ? save(saved, raw).pipe(Effect.ignore) : Effect.void,
        ),
        Effect.catch((error) =>
          Effect.logWarning("Discarding corrupt mobile connection catalog", error).pipe(
            Effect.andThen(deleteItem(CONNECTION_CATALOG_KEY)),
            Effect.andThen(loadLegacyCatalog()),
          ),
        ),
      );
    } else {
      catalog = yield* loadLegacyCatalog();
    }
    yield* Ref.set(state, Option.some(catalog));
    return catalog;
  });

  const read = lock.withPermits(1)(loadUnlocked());
  const update: CatalogStore["update"] = Effect.fn("mobile.connectionStorage.updateCatalog")(
    function* (transform) {
      yield* lock.withPermits(1)(
        Effect.gen(function* () {
          const next = transform(yield* loadUnlocked());
          const encoded = yield* encodeCatalog(next);
          yield* save(next, encoded);
          yield* Ref.set(state, Option.some(next));
        }),
      );
    },
  );

  return { read, update } satisfies CatalogStore;
});
