// oxlint-disable effecttsgo/node-builtin-import -- Generate a disposable signing key and simulate the Node HTTP/2 event stream.
import * as NodeCrypto from "node:crypto";
import * as NodeEvents from "node:events";
import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";

import { sendVoicePush, voicePushConfigured } from "./callbackPush.ts";

const { connect, readFile } = vi.hoisted(() => ({ connect: vi.fn(), readFile: vi.fn() }));
// oxlint-disable-next-line t3code/no-mock-soup-in-tests -- No requests may leave the process.
vi.mock("node:http2", () => ({ connect }));
// oxlint-disable-next-line t3code/no-mock-soup-in-tests -- Only a synthetic in-memory key may be read.
vi.mock("node:fs/promises", () => ({ readFile }));

const { privateKey, publicKey } = NodeCrypto.generateKeyPairSync("ec", {
  namedCurve: "prime256v1",
});
const token = "ab".repeat(32);
const id = "ff9a0c92-a791-4678-8837-e2b2ecec6fdc";

beforeEach(() => {
  vi.stubEnv("T3_VOICE_APNS_KEY_PATH", "/mock/key.p8");
  vi.stubEnv("T3_VOICE_APNS_KEY_ID", "TESTKEY123");
  vi.stubEnv("T3_VOICE_APNS_TEAM_ID", "TESTTEAM12");
  vi.stubEnv("T3_VOICE_APNS_PRODUCTION", undefined);
  readFile.mockResolvedValue(privateKey.export({ format: "pem", type: "pkcs8" }));
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.useRealTimers();
  vi.resetAllMocks();
});

function mockPush(status = 200, body = "") {
  const stream = Object.assign(new NodeEvents.EventEmitter(), {
    setEncoding: vi.fn(),
    end: vi.fn(() => {
      stream.emit("response", { ":status": status });
      stream.emit("data", body);
      stream.emit("end");
      stream.emit("close");
    }),
  });
  const client = Object.assign(new NodeEvents.EventEmitter(), {
    request: vi.fn((_headers: Record<string, string>) => stream),
    destroy: vi.fn(),
  });
  connect.mockReturnValueOnce(client);
  return { client, stream };
}

it("requires credentials before attempting a push", async () => {
  expect(voicePushConfigured()).toBe(true);
  vi.stubEnv("T3_VOICE_APNS_TEAM_ID", " ");
  expect(voicePushConfigured()).toBe(false);
  await expect(sendVoicePush(token, id)).rejects.toThrow("not configured");
  expect(connect).not.toHaveBeenCalled();
});

it("sends an immediate sandbox VoIP call with a verifiable ES256 provider token", async () => {
  vi.useFakeTimers({ now: 1_800_000_000_000 });
  const { client, stream } = mockPush();
  await sendVoicePush(token, id);
  expect(connect).toHaveBeenCalledWith("https://api.sandbox.push.apple.com");
  expect(readFile).toHaveBeenCalledWith("/mock/key.p8");
  const headers = client.request.mock.calls[0]![0];
  expect(headers).toMatchObject({
    ":method": "POST",
    ":path": `/3/device/${token}`,
    "apns-topic": "com.gruckion.t3code.voip",
    "apns-push-type": "voip",
    "apns-priority": "10",
    "apns-expiration": "0",
  });
  expect(stream.end).toHaveBeenCalledWith(JSON.stringify({ aps: {}, id }));
  expect(client.destroy).toHaveBeenCalled();
  const [scheme, jwt] = headers.authorization!.split(" ");
  expect(scheme).toBe("bearer");
  const [header, claims, signature] = jwt!.split(".");
  const decode = (value: string) => JSON.parse(Buffer.from(value, "base64url").toString());
  expect(decode(header!)).toEqual({ alg: "ES256", kid: "TESTKEY123" });
  expect(decode(claims!)).toEqual({ iss: "TESTTEAM12", iat: 1_800_000_000 });
  expect(
    NodeCrypto.verify(
      "sha256",
      Buffer.from(`${header}.${claims}`),
      {
        key: publicKey,
        dsaEncoding: "ieee-p1363",
      },
      Buffer.from(signature!, "base64url"),
    ),
  ).toBe(true);
});

it("uses production when enabled and propagates APNs rejections", async () => {
  vi.stubEnv("T3_VOICE_APNS_PRODUCTION", "1");
  const { client } = mockPush(410, '{"reason":"Unregistered"}');
  await expect(sendVoicePush(token, id)).rejects.toThrow(/410.*Unregistered/);
  expect(connect).toHaveBeenCalledWith("https://api.push.apple.com");
  expect(client.destroy).toHaveBeenCalled();
});

it("retries failed key reads and shares a fresh JWT across concurrent calls until refresh", async () => {
  vi.useFakeTimers({ now: 1_900_000_000_000 });
  vi.stubEnv("T3_VOICE_APNS_KEY_PATH", "/mock/rotated.p8");
  readFile.mockRejectedValueOnce(new Error("key unavailable"));
  await expect(sendVoicePush(token, id)).rejects.toThrow("key unavailable");
  expect(connect).not.toHaveBeenCalled();
  mockPush();
  mockPush();
  await Promise.all([sendVoicePush(token, id), sendVoicePush(token, id)]);
  expect(readFile).toHaveBeenCalledTimes(2);
  vi.advanceTimersByTime(55 * 60_000);
  mockPush();
  await sendVoicePush(token, id);
  expect(readFile).toHaveBeenCalledTimes(3);
});

it("closes a stalled connection and rejects the call", async () => {
  vi.useFakeTimers();
  const { client, stream } = mockPush();
  stream.end.mockImplementation(() => {});
  const result = expect(sendVoicePush(token, id)).rejects.toThrow("timed out");
  await vi.advanceTimersByTimeAsync(10_000);
  await result;
  expect(client.destroy).toHaveBeenCalled();
});

it("rejects connection errors without waiting for the timeout", async () => {
  const { client, stream } = mockPush();
  stream.end.mockImplementation(() => {
    client.emit("error", new Error("connection failed"));
  });
  await expect(sendVoicePush(token, id)).rejects.toThrow("connection failed");
  expect(client.destroy).toHaveBeenCalled();
});

it("rejects an aborted stream even if a 200 header arrived", async () => {
  const { client, stream } = mockPush();
  stream.end.mockImplementation(() => {
    stream.emit("response", { ":status": 200 });
    stream.emit("aborted");
    stream.emit("end");
  });
  await expect(sendVoicePush(token, id)).rejects.toThrow("aborted");
  expect(client.destroy).toHaveBeenCalled();
});
