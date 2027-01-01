import { expect, it, vi } from "vite-plus/test";

import { receiveSiriRequests, savedThreadReader, siriCallTarget } from "./siriCallTarget";

const MAC = "paired-mac";
type Call = { id: string; threadId: string; direct?: string };

function siri(pending: Call | null = null) {
  let emit: (call: Call) => void = () => {};
  const finished = vi.fn(async (_id: string, _accepted: boolean) => {});
  return {
    finished,
    ask(call: Call) {
      pending = call;
      emit(call);
    },
    expire() {
      pending = null;
    },
    native: {
      getPendingSiriCall: async () => pending,
      finishSiriCall: finished,
      addListener: (_event: "siriCallRequested", listener: (call: Call) => void) => {
        emit = listener;
        return { remove: () => {} };
      },
    },
  };
}
const accept = () =>
  vi.fn(async (_threadId: string, _id: string, _direct: boolean): Promise<boolean> => true);

function saved() {
  let resolve: (threadId: string | undefined) => void = () => {};
  const thread = new Promise<string | undefined>((done) => {
    resolve = done;
  });
  return { read: () => thread, resolve };
}

it("calls the saved chat once when Siri starts the app and no call was ever made", async () => {
  const call = { id: "1", threadId: "", direct: "1" };
  const { native, ask, finished } = siri(call);
  const request = accept();
  receiveSiriRequests(native, async () => "saved", request);
  ask(call);
  await vi.waitFor(() => expect(finished).toHaveBeenCalledWith("1", true));
  expect(request.mock.calls).toEqual([["saved", "1", true]]);
});

it("calls the chat that native saved without waiting for the saved selections", async () => {
  const { native, ask, finished } = siri();
  const request = accept();
  receiveSiriRequests(native, saved().read, request);
  ask({ id: "1", threadId: "native" });
  ask({ id: "2", threadId: "native", direct: "1" });
  expect(request.mock.calls).toEqual([
    ["native", "1", false],
    ["native", "2", true],
  ]);
  await vi.waitFor(() => expect(finished).toHaveBeenCalledTimes(2));
});

it("does not call for a request that Siri replaced or gave up on meanwhile", async () => {
  const { native, ask, expire, finished } = siri();
  const thread = saved();
  const request = accept();
  receiveSiriRequests(native, thread.read, request);
  ask({ id: "1", threadId: "", direct: "1" });
  ask({ id: "2", threadId: "", direct: "1" });
  thread.resolve("saved");
  await vi.waitFor(() => expect(finished).toHaveBeenCalledTimes(2));
  expect(request.mock.calls).toEqual([["saved", "2", true]]);
  ask({ id: "3", threadId: "", direct: "1" });
  expire();
  await vi.waitFor(() => expect(finished).toHaveBeenCalledWith("3", false));
  expect(request).toHaveBeenCalledTimes(1);
});

it("fails the request at once when there is no chat to call", async () => {
  const { native, finished } = siri({ id: "1", threadId: "", direct: "1" });
  const request = accept();
  receiveSiriRequests(native, async () => undefined, request);
  await vi.waitFor(() => expect(finished).toHaveBeenCalledWith("1", false));
  expect(request).not.toHaveBeenCalled();
});

it("fails at once on a locked start, then knows the chat after an unlock", async () => {
  const { native, ask, finished } = siri({ id: "1", threadId: "", direct: "1" });
  const request = accept();
  let locked = true;
  let load = () => {};
  const read = savedThreadReader({
    hydrated: new Promise((resolve) => {
      load = resolve;
    }),
    readable: async () => !locked,
    current: () => "saved",
  });
  receiveSiriRequests(native, read, request);
  await vi.waitFor(() => expect(finished).toHaveBeenCalledWith("1", false));
  expect(request).not.toHaveBeenCalled();

  locked = false;
  ask({ id: "2", threadId: "", direct: "1" });
  load();
  await vi.waitFor(() => expect(finished).toHaveBeenCalledWith("2", true));
  locked = true;
  ask({ id: "3", threadId: "", direct: "1" });
  await vi.waitFor(() => expect(finished).toHaveBeenCalledWith("3", true));
  expect(request.mock.calls).toEqual([
    ["saved", "2", true],
    ["saved", "3", true],
  ]);
});

it("keeps the paired Mac's last chat until another one opens or that chat is gone", () => {
  let shown: { environmentId: string; threadId: string } | undefined;
  const gone = new Set<string>();
  const published: string[] = [];
  const target = siriCallTarget({
    environmentId: MAC,
    lastThread: () => shown,
    exists: (thread) => !gone.has(thread.environmentId) && !gone.has(thread.threadId),
    publish: (threadId) => void published.push(threadId),
  });
  const open = (environmentId: string, threadId: string) => {
    shown = { environmentId, threadId };
    target.sync();
  };
  target.sync();
  open("other-mac", "other");
  expect(target.current()).toBeUndefined();
  open(MAC, "first");
  open(MAC, "first");
  open("other-mac", "other");
  expect(published).toEqual(["first"]);
  open(MAC, "second");
  expect(target.current()).toBe("second");
  gone.add("second");
  target.sync();
  open(MAC, "third");
  open("other-mac", "other");
  gone.add(MAC);
  target.sync();
  expect(published).toEqual(["first", "second", "", "third", ""]);
});
