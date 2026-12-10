import type { ClaudeMod } from "@t3tools/contracts";

import type {
  AgentInfo,
  BoxHoverProps,
  RenderElement,
  RenderNode,
  RenderSurface,
  SvgProps,
  TextHoverProps,
} from "./claudeCodeElements";

/**
 * A host for Claude Code mods (plugins with function hooks) inside T3 Code. It loads a mod's
 * compiled hooks module, runs its hooks as Claude Code's engine does (`on(event, matcher, hook)`,
 * each hook `($, e, next)`), and answers `$` with T3's own state, clock and surfaces. The
 * session's events come from the thread T3 already streams (modEvents.ts), so the mod's copy
 * here keeps the same state as the copy inside the Claude CLI, and its `ui.render` trees are
 * drawn by ModElement.tsx.
 */

type Unknowns = Readonly<Record<string, unknown>>;
type HookFn = (...args: ReadonlyArray<unknown>) => unknown;

const isHookFn = (value: unknown): value is HookFn => typeof value === "function";
export const isRecord = (value: unknown): value is Unknowns =>
  typeof value === "object" && value !== null && !Array.isArray(value);
const isAsyncIterable = (value: unknown): value is AsyncIterable<unknown, unknown> =>
  typeof value === "object" && value !== null && Symbol.asyncIterator in value;

interface Hook {
  readonly event: string;
  readonly matcher: Unknowns | null;
  readonly fn: HookFn;
}

/** The fields of `$.agent.list()` rows T3 knows from the thread. */
type AgentRow = Pick<AgentInfo, "id" | "description" | "type" | "status">;

interface StateRef {
  readonly plugin: string;
  readonly key: string;
  readonly id?: string;
}

interface Press {
  readonly fn: HookFn;
  readonly element: string;
  readonly component: string;
  readonly requestId: string;
}

/** What one dispatch's `$` reads and draws into; a render records the keys it read. */
interface DispatchScope {
  readonly runtime: ModRuntime;
  readonly reads: Set<string> | null;
  readonly component: string;
  readonly requestId: string;
}

// The `$` of each dispatch, back to its scope: read() and update() are handed `$` alone.
const scopes = new WeakMap<object, DispatchScope>();
// Elements built by this host's tables; a tree a hook returns holds only these and strings.
const builtElements = new WeakSet<object>();
const isBuiltElement = (value: unknown): value is RenderElement =>
  typeof value === "object" && value !== null && builtElements.has(value);

const scopeOf = (host: unknown): DispatchScope => {
  const scope = typeof host === "object" && host !== null ? scopes.get(host) : undefined;
  if (scope === undefined) throw new Error("claude-code: read and update take the hook's $");
  return scope;
};

const stateRefOf = (value: unknown): StateRef | undefined => {
  if (!isRecord(value)) return undefined;
  const ref = isRecord(value.ref) ? value.ref : value;
  const { plugin, key, id } = ref;
  if (typeof plugin !== "string" || typeof key !== "string") return undefined;
  return typeof id === "string" ? { plugin, key, id } : { plugin, key };
};
const stateKey = (ref: StateRef) => `${ref.plugin}\u0000${ref.key}\u0000${ref.id ?? ""}`;
const initialOf = (source: unknown): unknown =>
  isRecord(source) && isRecord(source.ref) ? source.initial : undefined;

// ---------- the element table ----------

const childrenOf = (value: unknown): RenderNode[] => {
  if (value === null || value === undefined || typeof value === "boolean") return [];
  if (typeof value === "string") return [value];
  if (typeof value === "number") return [String(value)];
  if (Array.isArray(value)) return value.flatMap(childrenOf);
  return isBuiltElement(value) ? [value] : [];
};

const primitivesOf = (props: Unknowns, skip: ReadonlySet<string>) => {
  const out: Record<string, string | number | boolean> = {};
  for (const [name, value] of Object.entries(props)) {
    if (skip.has(name)) continue;
    if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") {
      out[name] = value;
    }
  }
  return out;
};

const optionalString = (value: unknown) => (typeof value === "string" ? value : undefined);
const optionalBoolean = (value: unknown) => (typeof value === "boolean" ? value : undefined);
const optionalNumber = (value: unknown) =>
  typeof value === "number" && Number.isFinite(value) ? value : undefined;

const textHoverOf = (value: unknown): TextHoverProps | undefined => {
  if (!isRecord(value)) return undefined;
  const hover: TextHoverProps = {};
  const color = optionalString(value.color);
  if (color !== undefined) hover.color = color;
  const backgroundColor = optionalString(value.backgroundColor);
  if (backgroundColor !== undefined) hover.backgroundColor = backgroundColor;
  const dimColor = optionalBoolean(value.dimColor);
  if (dimColor !== undefined) hover.dimColor = dimColor;
  const bold = optionalBoolean(value.bold);
  if (bold !== undefined) hover.bold = bold;
  const underline = optionalBoolean(value.underline);
  if (underline !== undefined) hover.underline = underline;
  return hover;
};

const boxHoverOf = (value: unknown): BoxHoverProps | undefined => {
  if (!isRecord(value)) return undefined;
  const hover: BoxHoverProps = {};
  const scope = optionalString(value.scope);
  if (scope !== undefined) hover.scope = scope;
  const backgroundColor = optionalString(value.backgroundColor);
  if (backgroundColor !== undefined) hover.backgroundColor = backgroundColor;
  const borderColor = optionalString(value.borderColor);
  if (borderColor !== undefined) hover.borderColor = borderColor;
  if (value.display === "flex") hover.display = "flex";
  return hover;
};

const built = <E extends RenderElement>(element: E): E => {
  builtElements.add(element);
  return element;
};

const STYLE_SKIP = new Set(["children", "hover"]);

/** The table `$.ui.resolve(e)` answers: Claude Code Desktop's elements this host draws. */
function elementTable(scope: DispatchScope, surface: RenderSurface) {
  const box = (props: Unknowns) => {
    const hover = boxHoverOf(props.hover);
    return built({
      type: "Box",
      props: primitivesOf(props, STYLE_SKIP),
      ...(hover === undefined ? {} : { hover }),
      children: childrenOf(props.children),
    });
  };
  // An element this host does not draw yet shows what it holds, as an unknown element does.
  const fragment = (props: Unknowns) =>
    built({ type: "Box", props: { flexDirection: "column" }, children: childrenOf(props.children) });
  return {
    Box: box,
    Text: (props: Unknowns) => {
      const hover = textHoverOf(props.hover);
      return built({
        type: "Text",
        props: primitivesOf(props, STYLE_SKIP),
        ...(hover === undefined ? {} : { hover }),
        children: childrenOf(props.children),
      });
    },
    Button: (props: Unknowns) => {
      const key = optionalString(props.key) ?? "";
      const handle = isHookFn(props.onPress)
        ? scope.runtime.registerPress({
            fn: props.onPress,
            element: key,
            component: scope.component,
            requestId: scope.requestId,
          })
        : -1;
      const dimColor = optionalBoolean(props.dimColor);
      const hover = textHoverOf(props.hover);
      return built({
        type: "Button",
        props: {
          key,
          label: optionalString(props.label) ?? "",
          ...(props.plain === true ? { plain: true } : {}),
          ...(dimColor === undefined ? {} : { dimColor }),
          ...(props.variant === "primary" || props.variant === "secondary"
            ? { variant: props.variant }
            : {}),
        },
        press: { plugin: scope.runtime.mod.name, handle },
        ...(hover === undefined ? {} : { hover }),
        children: childrenOf(props.children),
      });
    },
    Link: (props: Unknowns) => {
      const label = optionalString(props.label);
      return built({
        type: "Link",
        props: { href: optionalString(props.href) ?? "", ...(label === undefined ? {} : { label }) },
        children: childrenOf(props.children),
      });
    },
    ...(surface === "terminal"
      ? {}
      : {
          Svg: (props: Unknowns) => {
            const svg: SvgProps = {
              source: optionalString(props.source) ?? "",
              alt: optionalString(props.alt) ?? "",
            };
            const width = optionalNumber(props.width);
            if (width !== undefined) svg.width = width;
            const height = optionalNumber(props.height);
            if (height !== undefined) svg.height = height;
            if (props.isInteractive === true) svg.isInteractive = true;
            return built({ type: "Svg", props: svg });
          },
        }),
    Input: fragment,
    Select: fragment,
    Code: fragment,
    Markdown: fragment,
    Progress: fragment,
    Client: fragment,
    Shader: fragment,
    Image: fragment,
  };
}

// ---------- the module kit ('claude-code' and the JSX globals) ----------

const fragmentElement = (children: ReadonlyArray<unknown>) =>
  built({ type: "Box", props: { flexDirection: "column" }, children: childrenOf(children) });

const unsupported = (name: string) => () => {
  throw new Error(`claude-code: ${name} is not available in T3 Code`);
};

/** What `import ... from 'claude-code'`, `h` and `Fragment` are inside a mod's module. */
const kit = {
  atom: (ref: unknown, initial: unknown) => ({ ref, initial }),
  read: async (host: unknown, source: unknown) => scopeOf(host).runtime.readState(host, source),
  update: async (host: unknown, target: unknown, change: unknown) =>
    scopeOf(host).runtime.updateState(host, target, change),
  derive: unsupported("derive"),
  memberOf: unsupported("memberOf"),
  h: (tag: unknown, props: unknown, ...children: Array<unknown>): unknown => {
    const given = isRecord(props) ? props : {};
    return isHookFn(tag) ? tag({ ...given, children }) : fragmentElement(children);
  },
  Fragment: (props: unknown) => fragmentElement(isRecord(props) ? [props.children] : []),
};

const KIT = Symbol.for("t3code.claudeMods.kit");
const KIT_SOURCE = `const kit = globalThis[Symbol.for("t3code.claudeMods.kit")];
export const { atom, read, update, derive, memberOf, h, Fragment } = kit;`;
let kitUrl: string | null = null;

/** The module's own code, linked to the kit in place of 'claude-code' and the JSX globals. */
function linkModule(code: string) {
  Reflect.set(globalThis, KIT, kit);
  kitUrl ??= URL.createObjectURL(new Blob([KIT_SOURCE], { type: "text/javascript" }));
  const linked = `import { h, Fragment } from ${JSON.stringify(kitUrl)};\n${code.replace(
    /from\s*["']claude-code["']/g,
    `from ${JSON.stringify(kitUrl)}`,
  )}`;
  return URL.createObjectURL(new Blob([linked], { type: "text/javascript" }));
}

// $.store outlives a session: one per mod for this page.
const stores = new Map<string, Map<string, string>>();

const matches = (matcher: Unknowns | null, e: Unknowns) =>
  matcher === null || Object.entries(matcher).every(([key, value]) => e[key] === value);

const NOT_HERE = "not available to mods in T3 Code";

export interface ModRuntimeOptions {
  readonly mod: ClaudeMod;
  /** The session the mod sees: the T3 thread. */
  readonly sessionId: string;
  readonly isDark: () => boolean;
  readonly toast: (text: string) => void;
}

/** One mod's hooks for one thread. */
export class ModRuntime {
  readonly mod: ClaudeMod;
  readonly sessionId: string;
  /** plan-progress style tools: what the copy here answered against what the CLI's copy did. */
  readonly mismatches: Array<string> = [];
  readonly errors: Array<string> = [];
  private readonly options: ModRuntimeOptions;
  private hooks: Array<Hook> = [];
  private readonly state = new Map<string, { readonly json: string; readonly version: number }>();
  private readonly renderReads = new Map<string, ReadonlySet<string>>();
  private readonly listeners = new Set<() => void>();
  private readonly cancels = new Set<() => void>();
  private readonly presses = new Map<number, Press>();
  private nextPress = 0;
  private readonly agents = new Map<string, AgentRow>();
  private readonly toolNames = new Set<string>();
  private readonly commandNames = new Set<string>();
  private replayAt: number | null = null;
  private changeTimer: ReturnType<typeof setTimeout> | null = null;
  private isDisposed = false;

  constructor(options: ModRuntimeOptions) {
    this.options = options;
    this.mod = options.mod;
    this.sessionId = options.sessionId;
  }

  /** Runs `register(on, options)` of every module. */
  async load() {
    for (const module of this.mod.modules) {
      const url = linkModule(module.code);
      try {
        const loaded: unknown = await import(/* @vite-ignore */ url);
        const register = isRecord(loaded) ? loaded.register : undefined;
        if (!isHookFn(register)) {
          this.errors.push(`${module.path}: no register export`);
          continue;
        }
        const on = (event: unknown, a: unknown, b?: unknown) => {
          if (typeof event !== "string") return;
          if (isHookFn(a)) this.hooks.push({ event, matcher: null, fn: a });
          else if (isHookFn(b)) this.hooks.push({ event, matcher: isRecord(a) ? a : null, fn: b });
        };
        await register(on, this.mod.options);
      } catch (cause) {
        this.errors.push(`${module.path}: ${String(cause)}`);
      } finally {
        URL.revokeObjectURL(url);
      }
    }
  }

  dispose() {
    this.isDisposed = true;
    for (const cancel of this.cancels) cancel();
    this.cancels.clear();
    this.listeners.clear();
    if (this.changeTimer !== null) clearTimeout(this.changeTimer);
  }

  /** The mod's tool as the session's tool list names it. */
  mcpToolName(name: string) {
    return `mcp__${this.mod.name}__${name}`;
  }

  hasTool(tool: string) {
    return this.toolNames.has(tool);
  }

  /** Events from before this moment are replayed: the clock reads their time and no sound plays. */
  setReplayAt(at: number | null) {
    this.replayAt = at;
  }

  now() {
    return this.replayAt ?? Date.now();
  }

  subscribe(listener: () => void) {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  setAgent(row: AgentRow) {
    this.agents.set(row.id, row);
  }

  // ---------- state ----------

  readState(host: unknown, source: unknown): unknown {
    const ref = stateRefOf(source);
    if (ref === undefined) throw new Error("claude-code: read takes an atom or a state reference");
    const key = stateKey(ref);
    scopeOf(host).reads?.add(key);
    const held = this.state.get(key);
    return held === undefined ? initialOf(source) : JSON.parse(held.json);
  }

  updateState(host: unknown, target: unknown, change: unknown): unknown {
    const ref = stateRefOf(target);
    if (ref === undefined || !isHookFn(change)) {
      throw new Error("claude-code: update takes an atom and a function");
    }
    const value: unknown = change(this.readState(host, target));
    this.writeState(ref, value);
    return value === undefined ? undefined : JSON.parse(JSON.stringify(value));
  }

  private writeState(ref: StateRef, value: unknown) {
    if (value === undefined) return;
    const key = stateKey(ref);
    const version = (this.state.get(key)?.version ?? 0) + 1;
    this.state.set(key, { json: JSON.stringify(value), version });
    for (const reads of this.renderReads.values()) {
      if (reads.has(key)) {
        this.changed();
        return;
      }
    }
  }

  // A redraw at most every 50 ms, as the engine's redraw rate holds a burst of writes together.
  private changed() {
    if (this.changeTimer !== null || this.isDisposed) return;
    this.changeTimer = setTimeout(() => {
      this.changeTimer = null;
      for (const listener of this.listeners) listener();
    }, 50);
  }

  // ---------- presses ----------

  registerPress(press: Press) {
    const handle = this.nextPress++;
    this.presses.set(handle, press);
    // Old trees' presses go once a few redraws have passed.
    this.presses.delete(handle - 2000);
    return handle;
  }

  async press(handle: number) {
    const press = this.presses.get(handle);
    if (press === undefined) return;
    try {
      await press.fn({
        plugin: this.mod.name,
        element: press.element,
        component: press.component,
        requestId: press.requestId,
        surface: "desktop",
      });
    } catch (cause) {
      this.report("ui.press", cause);
    }
  }

  // ---------- $ ----------

  private host(scope: DispatchScope) {
    const runtime = this;
    const options = this.options;
    const timer = (cancel: () => void) => {
      runtime.cancels.add(cancel);
      return {
        cancel: () => {
          cancel();
          runtime.cancels.delete(cancel);
        },
      };
    };
    const host = {
      plugin: { root: this.mod.root, name: this.mod.name },
      session: { id: async () => runtime.sessionId },
      state: {
        get: async (ref: unknown) => {
          const parsed = stateRefOf(ref);
          if (parsed === undefined) return { value: undefined, version: 0 };
          const key = stateKey(parsed);
          scope.reads?.add(key);
          const held = runtime.state.get(key);
          return held === undefined
            ? { value: undefined, version: 0 }
            : { value: JSON.parse(held.json), version: held.version };
        },
        set: async (ref: unknown, value: unknown) => {
          const parsed = stateRefOf(ref);
          if (parsed === undefined) return { isSet: false, version: 0 };
          runtime.writeState(parsed, value);
          return { isSet: true, version: runtime.state.get(stateKey(parsed))?.version ?? 0 };
        },
      },
      store: {
        get: async (key: string) => {
          const text = runtime.store().get(key);
          return text === undefined ? undefined : JSON.parse(text);
        },
        set: async (key: string, value: unknown) => {
          runtime.store().set(key, JSON.stringify(value));
        },
        delete: async (key: string) => {
          runtime.store().delete(key);
        },
        keys: async () => [...runtime.store().keys()],
      },
      clock: {
        now: async () => runtime.now(),
        sleep: (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)),
        after: (ms: number, callback: unknown) => {
          const id = setTimeout(() => {
            if (isHookFn(callback)) void Promise.resolve(callback()).catch(runtime.reporter("clock"));
          }, Math.max(0, ms));
          return timer(() => clearTimeout(id));
        },
        every: (ms: number, callback: unknown) => {
          const id = setInterval(() => {
            if (isHookFn(callback)) void Promise.resolve(callback()).catch(runtime.reporter("clock"));
          }, Math.max(16, ms));
          return timer(() => clearInterval(id));
        },
      },
      audio: {
        play: async (input: unknown) => {
          const asset = isRecord(input) ? optionalString(input.asset) : undefined;
          const file = runtime.mod.assets.find((entry) => entry.path === asset);
          if (file === undefined) throw new Error(`audio: no asset ${String(asset)}`);
          // A replayed event already sounded when it happened.
          if (runtime.replayAt !== null) return;
          await new Audio(file.dataUrl).play();
        },
      },
      tool: {
        register: async (spec: unknown) => {
          const name = isRecord(spec) ? optionalString(spec.name) : undefined;
          if (name !== undefined) runtime.toolNames.add(runtime.mcpToolName(name));
        },
        list: async () => [...runtime.toolNames].map((name) => ({ name })),
      },
      command: {
        register: async (spec: unknown) => {
          const name = isRecord(spec) ? optionalString(spec.name) : undefined;
          if (name !== undefined) runtime.commandNames.add(name);
        },
        run: async () => ({ deny: `$.command.run is ${NOT_HERE}` }),
      },
      agent: { list: async () => [...runtime.agents.values()].map((row) => ({ ...row })) },
      config: {
        list: async () => [
          { key: "theme", value: options.isDark() ? "dark" : "light" },
          { key: "language", value: "English" },
        ],
        set: async () => ({ deny: `$.config.set is ${NOT_HERE}` }),
      },
      env: { get: async () => undefined },
      fs: {
        read: async (path: string) => {
          throw Object.assign(new Error(`ENOENT: $.fs is ${NOT_HERE}, open '${path}'`), {
            code: "ENOENT",
          });
        },
      },
      http: {
        fetch: async () => {
          throw new Error(`$.http.fetch is ${NOT_HERE}`);
        },
      },
      process: {
        run: async (argv: ReadonlyArray<string>) => {
          throw new Error(`$.process.run(${argv[0] ?? ""}) is ${NOT_HERE}`);
        },
      },
      ui: {
        resolve: (e: unknown) =>
          elementTable(
            scope,
            isRecord(e) && e.surface === "terminal" ? "terminal" : "desktop",
          ),
        invalidate: () => runtime.changed(),
        toast: (text: unknown) => options.toast(String(text)),
        log: (text: unknown) => console.info(`${runtime.mod.name}: ${String(text)}`),
        status: () => undefined,
        open: async () => ({ isPlaced: false, reason: `panes are ${NOT_HERE}` }),
        close: async () => undefined,
        focus: async () => undefined,
        panes: async () => [],
        blit: async () => ({ deny: "T3 Code draws no terminal band" }),
      },
    };
    scopes.set(host, scope);
    return host;
  }

  private store() {
    let store = stores.get(this.mod.name);
    if (store === undefined) {
      store = new Map();
      stores.set(this.mod.name, store);
    }
    return store;
  }

  private reporter(event: string) {
    return (cause: unknown) => this.report(event, cause);
  }

  private report(event: string, cause: unknown) {
    console.warn(`${this.mod.name}: ${event} hook failed`, cause);
  }

  // ---------- dispatch ----------

  /**
   * Runs the hooks of `event` that match `e`, in the order they were added, each with `next`
   * to the ones after it and then `core`, the engine's own behaviour.
   */
  dispatch(
    event: string,
    e: Unknowns,
    core: (e: Unknowns) => unknown,
    scope: Pick<DispatchScope, "reads" | "component" | "requestId"> = {
      reads: null,
      component: "",
      requestId: "",
    },
  ): Promise<unknown> {
    const chain = this.hooks.filter((hook) => hook.event === event && matches(hook.matcher, e));
    const $ = this.host({ runtime: this, ...scope });
    const signal = new AbortController().signal;
    const run = async (index: number, current: Unknowns): Promise<unknown> => {
      const hook = chain[index];
      if (hook === undefined) return core(current);
      const next = Object.assign(
        (rewritten: unknown) => run(index + 1, isRecord(rewritten) ? rewritten : current),
        { signal },
      );
      try {
        return await hook.fn($, Object.freeze({ ...current }), next);
      } catch (cause) {
        this.report(event, cause);
        return run(index + 1, current);
      }
    };
    return run(0, e);
  }

  /** `turn.step`, whose hooks are async generators over the response's chunks. */
  async dispatchStep(e: Unknowns) {
    const chain = this.hooks.filter((hook) => hook.event === "turn.step");
    const $ = this.host({ runtime: this, reads: null, component: "", requestId: "" });
    const signal = new AbortController().signal;
    const answer = { turnId: e.turnId, index: 0, answer: "", toolUses: [], stopReason: "end_turn" };
    const run = (index: number, current: Unknowns): AsyncIterable<unknown> & { result: Promise<unknown> } => {
      const hook = chain[index];
      let settle: (value: unknown) => void = () => undefined;
      const result = new Promise<unknown>((resolve) => {
        settle = resolve;
      });
      async function* stream() {
        if (hook === undefined) {
          settle(answer);
          return answer;
        }
        const next = Object.assign(
          (rewritten: unknown) => run(index + 1, isRecord(rewritten) ? rewritten : current),
          { signal },
        );
        const inner = hook.fn($, Object.freeze({ ...current }), next);
        if (!isAsyncIterable(inner)) {
          settle(answer);
          return answer;
        }
        const iterator = inner[Symbol.asyncIterator]();
        for (;;) {
          const step = await iterator.next();
          if (step.done === true) {
            settle(step.value);
            return step.value;
          }
          yield step.value;
        }
      }
      return Object.assign(stream(), { result });
    };
    try {
      for await (const _chunk of run(0, e)) {
        // The engine streams chunks to the session here; the CLI already did.
      }
    } catch (cause) {
      this.report("turn.step", cause);
    }
  }

  /** Draws `component` on the desktop surface; its reads redraw it when written. */
  async render(component: string, props: Unknowns, requestId = component): Promise<RenderNode | null> {
    const reads = new Set<string>();
    const tree = await this.dispatch(
      "ui.render",
      {
        component,
        surface: "desktop",
        requestId,
        viewport: { columns: Number(props.bodyColumns ?? 100), rows: 40, isFullscreen: true },
        props,
      },
      () => null,
      { reads, component, requestId },
    );
    this.renderReads.set(requestId, reads);
    if (typeof tree === "string" || isBuiltElement(tree)) return tree;
    if (Array.isArray(tree)) return fragmentElement(tree);
    return null;
  }
}
