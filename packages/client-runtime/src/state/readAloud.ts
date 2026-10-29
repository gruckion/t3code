import { ReadAloudErrorReason, WS_METHODS } from "@t3tools/contracts";
import * as Schema from "effect/Schema";
import type { Atom } from "effect/reactivity";

import type { EnvironmentRegistry } from "../connection/registry.ts";
import { createEnvironmentRpcCommand } from "./runtime.ts";

export function createReadAloudEnvironmentAtoms<R, E>(
  runtime: Atom.AtomRuntime<EnvironmentRegistry | R, E>,
) {
  return {
    prepare: createEnvironmentRpcCommand(runtime, {
      label: "environment-command:read-aloud:prepare",
      tag: WS_METHODS.readAloudPrepare,
    }),
    synthesize: createEnvironmentRpcCommand(runtime, {
      label: "environment-command:read-aloud:synthesize",
      tag: WS_METHODS.readAloudSynthesize,
    }),
  };
}

const isReadAloudErrorReason = Schema.is(ReadAloudErrorReason);

/**
 * The reason of a squashed `ReadAloudError` failure, or null for any other failure. Structural:
 * a failed RPC's squashed cause is a tagged value, not always a decoded class instance.
 */
export function readAloudFailureReason(error: unknown): ReadAloudErrorReason | null {
  if (typeof error !== "object" || error === null) return null;
  if (!("_tag" in error) || error._tag !== "ReadAloudError") return null;
  if (!("reason" in error) || !isReadAloudErrorReason(error.reason)) return null;
  return error.reason;
}
