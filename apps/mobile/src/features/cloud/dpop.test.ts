/// <reference types="node" />

import * as NodeCrypto from "node:crypto";

import { vi } from "vite-plus/test";
import { describe, expect, it } from "@effect/vitest";
import { BearerConnectionTarget } from "@t3tools/client-runtime/connection";
import { RemoteEnvironmentAuthorization } from "@t3tools/client-runtime/authorization";
import { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { getEnvironmentSpeechStreamUrl } from "@t3tools/client-runtime/voice-input";
import { layerRemoteHttpClient } from "@t3tools/client-runtime/rpc";
import * as Layer from "effect/Layer";
import { DpopProof } from "@t3tools/client-runtime/relay";
import { verifyDpopProof } from "@t3tools/shared/dpop";
import * as Effect from "effect/Effect";

import { loadOrCreateDpopProofKeyPair, loadOrCreateProofKey } from "./dpop";
import * as Dpop from "./dpop";

vi.mock("expo-crypto", () => ({
  CryptoDigestAlgorithm: {
    SHA1: "SHA-1",
    SHA256: "SHA-256",
    SHA384: "SHA-384",
    SHA512: "SHA-512",
  },
  getRandomBytes: (byteCount: number) => new Uint8Array(NodeCrypto.randomBytes(byteCount)),
  getRandomBytesAsync: (byteCount: number) =>
    Promise.resolve(new Uint8Array(NodeCrypto.randomBytes(byteCount))),
  digest: (algorithm: string, data: unknown) => {
    if (!(data instanceof Uint8Array)) {
      return Promise.reject(new TypeError("expo-crypto digest data must be a typed array."));
    }
    return Promise.resolve(
      new Uint8Array(NodeCrypto.createHash(algorithm).update(data).digest()).buffer,
    );
  },
}));

const secureStore = new Map<string, string>();
vi.mock("expo-secure-store", () => ({
  getItemAsync: (key: string) => Promise.resolve(secureStore.get(key) ?? null),
  setItemAsync: (key: string, value: string) => {
    secureStore.set(key, value);
    return Promise.resolve();
  },
}));

vi.mock("expo", async () => {
  const { createNodeDpopKeysModule } = await import("./dpop.testing");
  const dpopKeys = createNodeDpopKeysModule();
  return { requireNativeModule: () => dpopKeys };
});

describe("mobile DPoP", () => {
  it.effect("persists and reuses the installation proof key", () =>
    Effect.gen(function* () {
      secureStore.clear();
      const first = yield* loadOrCreateDpopProofKeyPair();
      const second = yield* loadOrCreateDpopProofKeyPair();

      expect(second.privateJwk).toEqual(first.privateJwk);
    }).pipe(Effect.provide(Dpop.layer)),
  );

  it.effect("uses the key read at launch, and creates one on first use when none was stored", () =>
    Effect.gen(function* () {
      secureStore.clear();
      Dpop.prewarmDpopProofKeyPair();
      const created = yield* loadOrCreateDpopProofKeyPair();
      expect(secureStore.has("t3code.cloud.dpop-proof-key")).toBe(true);

      Dpop.prewarmDpopProofKeyPair();
      yield* Effect.promise(() => Promise.resolve());
      // The launch read already holds the key, so the load does not read storage again.
      secureStore.clear();
      const reused = yield* loadOrCreateDpopProofKeyPair();
      expect(reused.privateJwk).toEqual(created.privateJwk);
    }).pipe(Effect.provide(Dpop.layer)),
  );

  it.effect(
    "gets a signed media ticket while locked without opening a session or creating a key",
    () =>
      Effect.gen(function* () {
        secureStore.clear();
        const missing = yield* Effect.exit(Dpop.loadCallbackProofKey());
        expect(missing._tag).toBe("Failure");
        expect(secureStore.size).toBe(0);
        yield* loadOrCreateDpopProofKeyPair();
        const environmentId = EnvironmentId.make("paired");
        const httpBaseUrl = "https://paired.example";
        const target = new BearerConnectionTarget({
          label: "Paired",
          connectionId: "direct",
          environmentId,
        });
        const prepared = (expiresAtEpochMs: number) => ({
          target,
          environmentId,
          label: target.label,
          httpBaseUrl,
          socketUrl: "wss://paired.example",
          httpAuthorization: {
            _tag: "Dpop" as const,
            accessToken: "example-token",
            expiresAtEpochMs,
            directConnection: {
              connectionId: target.connectionId,
              httpBaseUrl,
              storedTokenOnly: true as const,
            },
          },
        });
        const ticket = (expiresAtEpochMs: number) =>
          getEnvironmentSpeechStreamUrl(prepared(expiresAtEpochMs));
        let token = "example-token";
        let host = "different-host";
        const request = vi.fn<typeof fetch>(async (input, init) => {
          if (String(input).endsWith("/.well-known/t3/environment")) {
            return Response.json({
              environmentId: host,
              label: "Paired",
              platform: { os: "darwin", arch: "arm64" },
              serverVersion: "9.0.0",
              capabilities: { repositoryIdentity: true },
            });
          }
          if (String(input).endsWith("/oauth/token")) {
            expect(init?.redirect).toBe("error");
            expect(
              verifyDpopProof({
                proof: new Headers(init?.headers).get("dpop")!,
                method: "POST",
                url: String(input),
                nowEpochSeconds: 0,
              }),
            ).toMatchObject({ ok: true });
            token = "renewed-token";
            return Response.json({
              access_token: token,
              issued_token_type: "urn:ietf:params:oauth:token-type:access_token",
              token_type: "DPoP",
              expires_in: 3600,
              scope: "orchestration:read orchestration:operate",
            });
          }
          const headers = new Headers(init?.headers);
          expect(headers.get("authorization")).toBe("DPoP " + token);
          expect(
            verifyDpopProof({
              proof: headers.get("dpop")!,
              method: "POST",
              url: String(input),
              nowEpochSeconds: 0,
              expectedAccessToken: token,
            }),
          ).toMatchObject({ ok: true });
          return Response.json({ ticket: "example-ticket", expiresAt: "2030-01-01T00:00:00.000Z" });
        });
        const http = Layer.merge(
          layerRemoteHttpClient(request),
          DpopProof.layerSigner({
            keyStore: "expo-secure-store",
            loadOrCreateKey: Dpop.loadCallbackProofKey(),
          }),
        );
        expect((yield* Effect.exit(ticket(0).pipe(Effect.provide(http))))._tag).toBe("Failure");
        expect(request).not.toHaveBeenCalled();
        const url = yield* ticket(10000).pipe(Effect.provide(http));
        expect(new URL(url).searchParams.get("wsTicket")).toBe("example-ticket");
        expect(request).toHaveBeenCalledOnce();
        const saved = new Map(secureStore);
        const expired = prepared(0);
        const renew = RemoteEnvironmentAuthorization.prepareCallbackConnection(expired).pipe(
          Effect.provide(http),
        );
        expect((yield* Effect.exit(renew))._tag).toBe("Failure");
        expect(token).toBe("example-token");
        expect(request).toHaveBeenCalledTimes(2);
        host = environmentId;
        const refreshed = yield* renew;
        const resumed = yield* getEnvironmentSpeechStreamUrl(refreshed).pipe(Effect.provide(http));
        expect(new URL(resumed).searchParams.get("wsTicket")).toBe("example-ticket");
        expect(token).toBe("renewed-token");
        expect(secureStore).toEqual(saved);
      }).pipe(Effect.provide(Dpop.layer)),
  );

  it.effect("signs proofs that the relay's verifier accepts", () =>
    Effect.gen(function* () {
      secureStore.clear();
      const key = yield* loadOrCreateProofKey();
      const url = "https://relay.t3.codes/v1/environments";
      const proof = yield* DpopProof.createProof({
        method: "GET",
        url,
        accessToken: "access-token",
        key,
      });

      // The proof's `iat` comes from the TestClock, which starts at 0.
      expect(
        verifyDpopProof({
          proof,
          method: "GET",
          url,
          nowEpochSeconds: 0,
          expectedAccessToken: "access-token",
        }),
      ).toMatchObject({ ok: true });
    }).pipe(Effect.provide(Dpop.layer)),
  );
});
