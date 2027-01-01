import { PrimaryConnectionTarget } from "@t3tools/client-runtime/connection";
import { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { expect, it, vi } from "vite-plus/test";

import { fakeTimers, stubGlobal } from "../../test/render";
import { liveVoiceThreadKey, startLiveVoice, stopLiveVoice } from "./liveVoice";

const target = new PrimaryConnectionTarget({
  environmentId: EnvironmentId.make("voice"),
  label: "Voice",
  httpBaseUrl: "http://voice.test",
  wsBaseUrl: "ws://voice.test",
});

/** A call on a real peer connection, with a silent microphone and a host that never answers. */
async function startCall() {
  const resources = new AsyncDisposableStack();
  const context = new AudioContext();
  resources.defer(() => context.close());
  const { stream } = context.createMediaStreamDestination();
  resources.use(vi.spyOn(navigator.mediaDevices, "getUserMedia").mockResolvedValue(stream));
  resources.use(stubGlobal("fetch", () => new Promise(() => {})));
  let state: RTCPeerConnectionState = "new";
  resources.use(
    vi.spyOn(RTCPeerConnection.prototype, "connectionState", "get").mockImplementation(() => state),
  );
  const close = resources.use(vi.spyOn(RTCPeerConnection.prototype, "close"));
  const offer = resources.use(vi.spyOn(RTCPeerConnection.prototype, "setLocalDescription"));
  const onError = vi.fn();
  resources.defer(stopLiveVoice);
  startLiveVoice({
    threadKey: "voice:thread",
    prepared: {
      environmentId: target.environmentId,
      label: target.label,
      httpBaseUrl: target.httpBaseUrl,
      socketUrl: target.wsBaseUrl,
      httpAuthorization: null,
      target,
    },
    send: async () => "failed",
    onError,
  });
  await vi.waitFor(() => expect(offer).toHaveBeenCalledOnce());
  await offer.mock.results[0]?.value;
  const peer = offer.mock.contexts[0];
  expect.assert(peer instanceof RTCPeerConnection);
  // Only timers started by a state change are fake, so none may be left after the call.
  resources.use(fakeTimers());
  return {
    close,
    onError,
    change(next: RTCPeerConnectionState) {
      state = next;
      peer.dispatchEvent(new Event("connectionstatechange"));
    },
    [Symbol.asyncDispose]: () => resources.disposeAsync(),
  };
}

it("keeps the same call when the network returns, and ends it when it does not", async () => {
  await using call = await startCall();
  call.change("connected");
  call.change("disconnected");
  vi.advanceTimersByTime(9_000);
  call.change("connected");
  vi.advanceTimersByTime(60_000);
  expect(liveVoiceThreadKey()).toBe("voice:thread");
  expect(call.close).not.toHaveBeenCalled();

  call.change("disconnected");
  vi.advanceTimersByTime(10_000);
  expect(liveVoiceThreadKey()).toBeNull();
  expect(call.close).toHaveBeenCalledOnce();
  expect(call.onError).toHaveBeenCalledOnce();
});

it("ends the call at once when the connection fails", async () => {
  await using call = await startCall();
  call.change("connected");
  call.change("disconnected");
  call.change("failed");
  expect(liveVoiceThreadKey()).toBeNull();
  expect(call.onError).toHaveBeenCalledOnce();
  expect(vi.getTimerCount()).toBe(0);
});

it.each(["connected", "disconnected"] as const)(
  "hangs up normally while %s and leaves no timer behind",
  async (state) => {
    await using call = await startCall();
    call.change("connected");
    if (state === "disconnected") call.change(state);
    stopLiveVoice();
    expect(liveVoiceThreadKey()).toBeNull();
    expect(call.close).toHaveBeenCalledOnce();
    expect(vi.getTimerCount()).toBe(0);
    call.change("disconnected");
    vi.advanceTimersByTime(60_000);
    expect(vi.getTimerCount()).toBe(0);
    expect(call.onError).not.toHaveBeenCalled();
  },
);
