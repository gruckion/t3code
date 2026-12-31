// oxlint-disable effecttsgo/node-builtin-import -- The Node APNs adapter reads a PKCS#8 file and signs ES256 in IEEE P1363 format.
import * as NodeCrypto from "node:crypto";
import * as NodeFSP from "node:fs/promises";
import * as NodeHttp2 from "node:http2";

function configuration() {
  const keyPath = process.env.T3_VOICE_APNS_KEY_PATH?.trim();
  const keyId = process.env.T3_VOICE_APNS_KEY_ID?.trim();
  const teamId = process.env.T3_VOICE_APNS_TEAM_ID?.trim();
  if (!keyPath || !keyId || !teamId) return;
  const production = /^(1|true)$/i.test(process.env.T3_VOICE_APNS_PRODUCTION?.trim() ?? "");
  return { keyPath, keyId, teamId, production };
}

export function voicePushConfigured(): boolean {
  return configuration() !== undefined;
}

type Configuration = NonNullable<ReturnType<typeof configuration>>;

function encode(value: object) {
  return Buffer.from(JSON.stringify(value)).toString("base64url");
}

async function signToken({ keyPath, keyId, teamId }: Configuration, iat: number) {
  const key = NodeCrypto.createPrivateKey(await NodeFSP.readFile(keyPath));
  if (key.asymmetricKeyType !== "ec" || key.asymmetricKeyDetails?.namedCurve !== "prime256v1") {
    throw new Error("APNs requires a P-256 signing key");
  }
  const input = `${encode({ alg: "ES256", kid: keyId })}.${encode({ iss: teamId, iat })}`;
  const signature = NodeCrypto.sign("sha256", Buffer.from(input), {
    key,
    dsaEncoding: "ieee-p1363",
  });
  return `${input}.${signature.toString("base64url")}`;
}

// APNs expects provider tokens to be refreshed between 20 and 60 minutes apart.
let cached: { config: string; issued: number; token: Promise<string> } | undefined;

function providerToken(config: Configuration) {
  // oxlint-disable-next-line effecttsgo/global-date -- APNs checks the JWT against wall-clock epoch seconds.
  const now = Math.floor(Date.now() / 1000);
  const identity = JSON.stringify(config);
  if (cached?.config === identity && now >= cached.issued && now - cached.issued < 45 * 60) {
    return cached.token;
  }
  const token = signToken(config, now).catch((error: unknown) => {
    if (cached?.token === token) cached = undefined;
    throw error;
  });
  cached = { config: identity, issued: now, token };
  return token;
}

export async function sendVoicePush(token: string, id: string): Promise<void> {
  const config = configuration();
  if (!config) throw new Error("Voice APNs is not configured");
  if (!/^[a-f0-9]+$/i.test(token)) throw new Error("Invalid VoIP device token");
  const jwt = await providerToken(config);
  const client = NodeHttp2.connect(
    config.production ? "https://api.push.apple.com" : "https://api.sandbox.push.apple.com",
  );
  const { promise, resolve, reject } = Promise.withResolvers<void>();
  // oxlint-disable-next-line effecttsgo/global-timers -- Bound the entire HTTP/2 exchange including connection setup.
  const timeout = setTimeout(() => reject(new Error("APNs request timed out")), 10_000);
  try {
    client.on("error", reject);
    const request = client.request({
      ":method": "POST",
      ":path": `/3/device/${token}`,
      authorization: `bearer ${jwt}`,
      "apns-topic": "com.gruckion.t3code.voip",
      "apns-push-type": "voip",
      "apns-priority": "10",
      "apns-expiration": "0",
      "content-type": "application/json",
    });
    let status: number | undefined;
    let body = "";
    request.on("error", reject);
    request.once("aborted", () => reject(new Error("APNs stream aborted")));
    request.once("close", () => reject(new Error("APNs stream closed before response")));
    request.once("response", (headers) => {
      status = headers[":status"];
    });
    request.setEncoding("utf8");
    request.on("data", (chunk: string) => {
      body += chunk;
    });
    request.once("end", () => {
      if (status === 200) resolve();
      else reject(new Error(`APNs rejected VoIP push (${status ?? "no status"}): ${body}`));
    });
    request.end(JSON.stringify({ aps: {}, id }));
    await promise;
  } finally {
    clearTimeout(timeout);
    client.destroy();
  }
}
