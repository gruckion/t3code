import { createModUiEnvironmentAtoms } from "@t3tools/client-runtime/state/mod-ui";

import { connectionAtomRuntime } from "../connection/runtime";

export const modUiEnvironment = createModUiEnvironmentAtoms(connectionAtomRuntime);
