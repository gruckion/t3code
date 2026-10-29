// THROWAWAY read-aloud experiment 7: the exp3 payload over the WS RPC.
import { WS_METHODS } from "@t3tools/contracts";
import { createEnvironmentRpcCommand } from "@t3tools/client-runtime/state/runtime";

import { connectionAtomRuntime } from "../../connection/runtime";

export const readAloudExpFetch = createEnvironmentRpcCommand(connectionAtomRuntime, {
  label: "read-aloud-exp:fetch",
  tag: WS_METHODS.readAloudExpFetch,
});
