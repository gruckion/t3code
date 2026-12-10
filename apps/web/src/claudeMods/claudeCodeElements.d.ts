// Copied from the declarations Claude Code 2.1.341 writes for mods (claude-code.d.ts,
// module 'claude-code'): the element tree a ui.render hook returns, each element's props and the agent rows,
// with every type they name. Regenerate from a newer file rather than editing by hand.

/**
 * One agent loop of this session as `$.agent.list()` returns it: a subagent
 * or a teammate.
 */
export type AgentInfo = {
    /**
     * The agent's one id: `agent.spawn` answers it as `agentId`, its loop's
     * events carry it as `agentId`, a spawn inside it as `parentAgentId`.
     *
     * The Agent tool's record spells it `agentId` too, the classic events
     * (SubagentStart, SubagentStop, TeammateIdle) `agent_id`. A teammate in a
     * terminal pane of its own runs no loop here: its id is its address.
     */
    id: string;
    /**
     * A teammate's address in its team, `<name>@<team>`, which the roster keys
     * it by; absent for any other agent.
     *
     * It joins `agent.spawn`'s `teammateId` and the Agent tool's `teammate_id`,
     * and no event's `agentId`: that is `id`. A respawn under the name keeps it.
     */
    teammateId?: string;
    /**
     * The Agent call's own `description` of the task (a few words), as an
     * `agent.spawn` hook left it.
     */
    description: string;
    /**
     * The agent type it was spawned as, `agent.spawn`'s `subagentType`
     * (`general-purpose`, `Explore`, ...); `teammate` for one spawned as none.
     *
     * A teammate's classic events give its `name` as `agent_type`, not this.
     */
    type: string;
    /**
     * Where its loop stands now (AgentStatus): a teammate that waits for a
     * message is `idle`, not `running`.
     *
     * One in a terminal pane of its own is `running` or `idle` by what it last
     * wrote in its team's roster, at a turn's start and at its end: a pane that
     * is closed or dies leaves that word standing.
     */
    status: AgentStatus;
    /**
     * The id of the agent whose loop spawned it; absent when the main loop
     * did.
     */
    parentId?: string;
    /**
     * The plugin whose `$.agent.spawn` (or Agent `$.tool.call`) started it;
     * absent when the model or the person did.
     *
     * The origin axis: which plugin caused it, whichever loop that hook ran in.
     */
    spawnedBy?: string;
    /**
     * What SendMessage addresses it by (`Agent({ name })`, or the engine's own
     * for a background agent), when it has one; not `description` or `type`.
     *
     * A teammate's is its name in the team, with a suffix when the call's was
     * taken. Two agents may hold one name: `id` tells them apart.
     */
    name?: string;
    /**
     * Which kind of task the engine keeps it as: `local_agent` for every
     * subagent, whatever its `type`; `in_process_teammate` for a teammate.
     */
    kind: 'local_agent' | 'in_process_teammate';
    /**
     * The task's own status, as the engine stores it: `status` before it tells
     * `waiting` and `idle` apart.
     *
     * A subagent that ended its turn is `completed` here whatever still holds
     * it, and a teammate between turns `running`.
     */
    taskStatus: 'pending' | 'running' | 'completed' | 'failed' | 'killed' | 'paused';
    /**
     * What it is doing: its latest progress summary as stored, line breaks and
     * all, else `description`. The summary is a model's text.
     */
    label: string;
    /**
     * When it started, in milliseconds since the epoch.
     */
    startTime: number;
    /**
     * The directory it works in: its own (a worktree), else the session's.
     */
    cwd: string;
    /**
     * The id of the model it runs on, a subagent's moving with a fallback;
     * absent where the engine has none (a teammate in a pane of its own).
     */
    model?: string;
    /**
     * The effort set for it (its definition's or the call's), a level or a
     * number, as written; absent when it takes the session's, or its effort is fixed.
     *
     * What a request carries may be less: a model caps it, or takes none
     * (`lastRequest`).
     */
    effort?: ModelEffort | number;
    /**
     * The context window of `model` in tokens, what `tokenCount` is a share
     * of; absent when `model` is.
     */
    contextWindowSize?: number;
    /**
     * The tokens it has used: its latest request's input and all its output;
     * 0 before the first reading.
     */
    tokenCount: number;
    /**
     * Its last 16 `tokenCount` readings, oldest first, about five seconds
     * apart, the last one `tokenCount` itself.
     *
     * The engine keeps them whether or not a plugin is loaded, and starts them
     * over once the agent's row goes.
     */
    tokenSamples: number[];
    /**
     * The last request of its loop that the API began to answer; absent before
     * the first, and for a teammate in a pane of its own.
     */
    lastRequest?: AgentRequest;
    /**
     * Its own requests' tokens, one entry a model that answered, so a change of
     * model mid-run starts another; absent until `/cost` counts a request.
     *
     * Every request `/cost` counts for it, once: its steps and their retries,
     * its compactions, summaries, advisor, web tools and settings hooks, and
     * auto mode's billed classifier calls on its tool calls and compactions. Not
     * a subagent's or forked skill's, nor a response a hook made up. The observer
     * of an agent it starts adds what its first run asks beside its own steps.
     *
     * A request stopped or cut mid-stream counts too, its input as the response
     * began. Its output is an estimate from what had streamed, not a floor: a
     * little over the bill for text, and low when a long tool call was being
     * written, whose input the API holds until it is whole.
     *
     * They go on over its turns and resumes, plugins or none. They start over
     * where the session's total is reset or swapped for a stored one (`/clear`,
     * `/resume`, a new process), which holds no agent's part.
     *
     * @example
     * const output = (agent.usage ?? []).reduce((n, u) => n + u.output_tokens, 0)
     */
    usage?: TurnUsage[];
    /**
     * What `/cost` was credited for the requests of `usage`: a part of
     * `$.session.usage()`'s `cost`, so an estimate too (SessionCost).
     *
     * `/cost` prices the model asked for (or the API's own fallback), so where a
     * gateway answers on another, `usage` names a model this was not priced at.
     *
     * Fast mode, long prompts and search fees are in it, which the counts of
     * `usage` do not tell. Absent only where the host keeps no cost ledger of
     * the agent: a teammate in a pane of its own.
     */
    cost?: SessionCost;
    /**
     * Whether the at-a-glance agent list holds a row for it (`AgentRow`),
     * anywhere in its tree and hidden or not; false where the layout draws no
     * agent rows.
     *
     * A finished subagent keeps one, undrawn, until the engine drops its task.
     */
    hasRow: boolean;
};

/**
 * One request of an agent's loop (a `turn.step`'s) as it went out, past caps,
 * fallbacks and a hook's rewrite.
 */
export type AgentRequest = {
    /**
     * When it was sent, in `$.clock.now()`'s milliseconds: the moment a cache
     * lifetime counts from, which is the request's start, not its response's end.
     *
     * A retry that was answered is sent at its own time.
     */
    at: number;
    /**
     * The model that answered, as the step's `usage.model` has it.
     */
    model: string;
    /**
     * The effort it carried; absent where none was sent.
     *
     * The step's `effort` as the hooks left it, unless a limit lowered it or
     * another level was in force (TurnStepInput).
     */
    effort?: ModelEffort | number;
    /**
     * How long from `at` the cache holds what it wrote, the shorter when it
     * wrote both; when it only read, what the agent's last write was given.
     *
     * Absent where it neither read nor wrote, or no lifetime was reported. A
     * progress summary reading the same prompt later renews it unseen.
     *
     * @example
     * const ttlMs = last.cacheTtl === "1h" ? 3_600_000 : 300_000
     * const leftMs = last.at + ttlMs - (await $.clock.now())
     */
    cacheTtl?: '5m' | '1h';
};

/**
 * What an `agent.spawn` hook returns and what `next(e)` resolves to: the
 * started subagent's `{ model, agentId }`, or `{ deny: reason }`, refusing it.
 *
 * It and `$.agent.spawn(input)` resolve once the subagent started; its answer
 * is its own `turn.complete`, carrying this `agentId`. Keep the id and set
 * `got[agentId]` to what waits; a `turn.complete` hook resolves it:
 *
 * @example
 * on("turn.complete", ($, e, next) => (got[e.agentId]?.(e.answer), next(e)))
 */
export type AgentSpawnResult = {
    /**
     * What the subagent runs on: from core the resolved id; from a hook an
     * alias (`haiku`) or an id.
     */
    model: string;
    /**
     * The started subagent's id: the same string its loop's `tool.call`
     * events carry as `agentId` and `$.agent.list()` lists it by.
     *
     * A workflow's remote agent has no local loop, so nothing else carries
     * it. Set by core; a hook that answers without `next` started none.
     */
    agentId?: string;
    /**
     * A started teammate's address in its team, `<name>@<team>`, as
     * `$.agent.list()` gives it; absent for any other agent.
     *
     * Set by core. It joins the list's `teammateId` and the tool's
     * `teammate_id`; every event of the teammate's loop carries `agentId`.
     */
    teammateId?: string;
    deny?: undefined;
} | {
    /**
     * Refuses the spawn, so nothing starts; the text is the Agent tool's
     * error, the error a workflow script's `agent()` call throws, or the
     * answer of the command that asked for a fork.
     *
     * Returned after a `next(e)` was answered it fails the hook: its
     * `.catch` is asked (a deny from it fails too), or it is skipped by
     * name and its last `next` stands.
     */
    deny: string;
    model?: undefined;
    agentId?: undefined;
    teammateId?: undefined;
};

/**
 * Where an agent's loop stands: `pending` (not started), `running` a turn,
 * `waiting` (held), `idle` (between turns, until a message wakes it), or ended.
 *
 * `waiting` is on background work it owns, on a plan's approval or, in a
 * background subagent, on an Agent call alone. Ended is `completed`, `failed`
 * or `killed` (stopped); a message may yet resume one, under the same id.
 */
export type AgentStatus = 'pending' | 'running' | 'waiting' | 'idle' | 'completed' | 'failed' | 'killed';

/**
 * The `Box` props a `hover` may override, none of which moves the Box's
 * siblings, and `scope`, which names the hover group the Box joins.
 *
 * The surface applies a hover as the pointer moves and as what is drawn
 * under a resting pointer changes; a reveal that keeps moving what it rests
 * on settles, never loops.
 */
export type BoxHoverProps = {
    /**
     * Names a hover group of this plugin's: every element it draws with the
     * same `scope`, in any site but a `Backdrop` or an `Underlay`, lights while
     * any is hovered, reveals included.
     *
     * A Pane row and a mark on a transcript message can share one. Another
     * plugin's elements under the same string are a different group. One to
     * 64 characters, no control characters; no keyed Box needed; no hook runs.
     */
    scope?: string;
    /**
     * Restyles a border the Box has; it adds none.
     */
    borderStyle?: string;
    borderColor?: Color;
    borderDimColor?: boolean;
    backgroundColor?: Color;
    /**
     * `"flex"` alone, on a Box drawn `display: "none"`: with a `scope`, every
     * member of the lit group is revealed, in whichever site it sits.
     *
     * So a pointer on a glyph in the transcript can swap an entry into a fixed
     * row of the band, or reveal an absolutely positioned card.
     */
    display?: 'flex';
    /**
     * Moves a Box drawn `position: "absolute"`, as `left`, `right` and
     * `bottom` do; none of the four moves a Box in the flow. Whole cells or
     * part of one, as the Box's own `top`.
     */
    top?: number;
    left?: number;
    right?: number;
    bottom?: number;
};

/**
 * The props of `Box`: the layout, position, margin, padding and border props
 * of Ink's Box a tree may set, and the two of hover.
 */
export type BoxProps = {
    /**
     * Makes the Box a hover scope: while the pointer is anywhere over it, its
     * own `hover` and that of every element beneath it apply.
     *
     * A nested Box with a `key` of its own scopes what is beneath it, a placed
     * card outside its rows included. A key a sibling Box already took, or one
     * that is no plain string, names no scope: hovers beneath it stay inert.
     */
    key?: string;
    /**
     * Style overrides applied by the surface while the pointer is over the
     * nearest keyed `Box`, this one included, or, given a `scope`, its group.
     *
     * No hook runs and nothing crosses to the plugin. To reveal on hover, draw
     * the Box `display: "none"` with `hover: { display: "flex" }` in a visible
     * keyed Box or under a `scope`; on a `position: "absolute"` Box, no reflow.
     */
    hover?: BoxHoverProps;
    /**
     * `"absolute"` leaves the flow, as in CSS: placed against its parent by
     * the offsets, no room among its siblings, painted over those before it.
     *
     * So showing or moving it (a hover may) moves nothing; the pointer on it is
     * on its parent. Clipped, pointer and paint, by the region its site is in
     * (viewport, pane, band), by the site itself on the main screen or export
     * and, on the terminal, while a dialog is open.
     * In a `BesidePrompt` cell it floats past the cell (see its `floatRows`).
     *
     * @example <Box key="k"><Text>glyph</Text><Box position="absolute" top={-2}
     *   left={2} display="none" hover={{ display: 'flex' }}>the card</Box></Box>
     */
    position?: 'relative' | 'absolute';
    /**
     * Rows from the parent's top edge, in character cells, negative above the
     * edge. With `bottom` and no `height` the Box spans the two.
     *
     * This and the other three offsets take any finite number, and a surface
     * draws at the nearest place it has. The terminal's is a whole cell, a half
     * going right or down; so is that of an app that has not said it draws part
     * of one. A `Client`'s own tree is not rounded for such an app, which places
     * the Box as if that side were left out.
     *
     * @example <Box position="absolute" top={1.4} left={2.5}>moving</Box>
     */
    top?: number;
    /**
     * Columns from the parent's left edge, in character cells, whole or part
     * (see `top`), negative left of the edge.
     *
     * With `right` and no `width` the Box spans the two.
     */
    left?: number;
    /**
     * Columns from the parent's right edge, in character cells, whole or part
     * (see `top`), negative right of the edge.
     */
    right?: number;
    /**
     * Rows from the parent's bottom edge, or from the line `anchor` names, in
     * character cells, whole or part (see `top`), negative below the edge.
     */
    bottom?: number;
    /**
     * What a floating Box's `bottom` counts from, in place of its parent's edge:
     * a relation the surface keeps as its layout moves, with no hook run.
     *
     * `"above"`: up from a line clear of the prompt, of all that is stacked on
     * it and of the Box's own cell at its whole height, whichever is highest; so
     * a cell tall enough lifts the Box past `floatRows`, out of sight. `bottom`
     * left out is 0. `left` and `right` still count from the parent.
     *
     * For the outermost `position: "absolute"` Box of a `BesidePrompt` cell, and
     * never with `top`. Anywhere else, a `Client`'s own tree included, the tree
     * is refused.
     *
     * @example <Box position="absolute" anchor="above" right={0}
     *   borderStyle="round">above the band</Box>
     */
    anchor?: 'above';
    flexDirection?: 'row' | 'column' | 'row-reverse' | 'column-reverse';
    flexGrow?: number;
    flexShrink?: number;
    flexWrap?: 'nowrap' | 'wrap' | 'wrap-reverse';
    alignItems?: 'flex-start' | 'center' | 'flex-end' | 'stretch';
    alignSelf?: 'flex-start' | 'center' | 'flex-end' | 'auto';
    justifyContent?: 'flex-start' | 'center' | 'flex-end' | 'space-between' | 'space-around' | 'space-evenly';
    /**
     * Space between the children, across and down, in cells or a step name.
     * Spacing flows from the parent: set `gap` on the Box rather than a margin
     * on each child. A graphical surface draws `xs` between the Buttons of a
     * row Box with no gap; the terminal draws them as written.
     */
    gap?: Space;
    columnGap?: Space;
    rowGap?: Space;
    width?: number | string;
    height?: number | string;
    minWidth?: number | string;
    minHeight?: number | string;
    margin?: Space;
    marginX?: Space;
    marginY?: Space;
    marginTop?: Space;
    marginBottom?: Space;
    marginLeft?: Space;
    marginRight?: Space;
    padding?: Space;
    paddingX?: Space;
    paddingY?: Space;
    paddingTop?: Space;
    paddingBottom?: Space;
    paddingLeft?: Space;
    paddingRight?: Space;
    borderStyle?: string;
    borderColor?: Color;
    borderDimColor?: boolean;
    backgroundColor?: Color;
    overflow?: 'visible' | 'hidden';
    /**
     * `"scroll"`, for a chart or table whose rows must stay lined up: the lines
     * inside keep their full width and scroll sideways together, and `maxLines`
     * has no effect. The terminal and VS Code can't scroll sideways, so they cut
     * each Text at the Box's edge, as `truncate-end` unless its `wrap` already
     * cuts. A Box inside with its own `width` keeps what it holds as written.
     */
    overflowX?: 'visible' | 'scroll';
    /**
     * In a `Pane`, makes this Box the part that scrolls: what is stacked above
     * and below it stays put, as a header or a reply field does.
     *
     * It takes the rows the rest leaves, so set no height on it,
     * put nothing beside it, and keep the rest shorter than the pane. The wheel, the scroll keys and `$.ui.scroll`
     * move what it holds, and `ui.scroll` counts its rows alone. While it holds
     * more than shows, a row under it counts the rest. One to a tree.
     * Terminal only for now: other surfaces scroll the whole tree.
     *
     * Each Box around it ignores `height`, `minHeight`, `position`, `flexWrap` and
     * its other children's percentage heights.
     *
     * @example <Box flexDirection="column"><Box overflowY="scroll">{log}</Box>
     *   <Input key="reply" onSubmit={send} /></Box>
     */
    overflowY?: 'scroll';
    display?: 'flex' | 'none';
    /**
     * Puts the Box and all it holds on the surface's monospaced cell, for art
     * drawn in characters: the face of its text, spaces kept, and the cell that
     * its own and its descendants' sizes, offsets and spacing count in.
     *
     * A `Client` it holds counts `surface.columns`, `rows` and pointer cells in
     * that cell; a `mono` Box within the Client's own tree does not change them.
     * A step name (`md`) takes its cells, as on the terminal; a Text's `size`, a
     * control, `Code`, `Markdown` and `Svg` keep their own measure.
     *
     * Off the terminal a border keeps the surface's own measure, so what it holds
     * starts off the grid: draw the frame in characters to stay on it.
     *
     * A glyph the face lacks (it may lack braille, half blocks, CJK and emoji)
     * keeps its own width and can shift or wrap its row: place it in a Box of its
     * own, `width={1}`, or `width={2}` for a wide one.
     *
     * `false` draws as absent: it undoes no `mono` above. Set either way, the
     * Box holds no drawing of the engine's own (what `next(e)` may answer), as
     * one with a size holds none. The terminal is always so and ignores it, and
     * a surface that does not know it draws as without.
     *
     * @example <Box mono width={12} height={4}><Client key="cat"
     *   module="./cat.tsx" width="100%" height={4} /></Box>
     */
    mono?: boolean;
    /**
     * Softens what the Box itself draws and holds, never what is behind it, by
     * a number of cells from 0 to 4, whole or part: a glow is a blurred Box of
     * fills, with sharp text in a Box placed after it. Layout, size and where the
     * pointer lands do not change, and what spreads past the Box is cut where its
     * site or `Client` is.
     *
     * Desktop draws it: a cell is a blur radius of one column, the monospaced
     * one in a `mono` Box and the width of the site's "0" outside one, and shows
     * about three times as far. It draws the Box sharp under forced colors, more
     * contrast, reduced transparency, in print and while it has no GPU to draw
     * with, as do the terminal, VS Code, the phones, a browser tab and an app that
     * does not know the prop.
     *
     * Set to anything, 0 included, the Box is `position: "absolute"` or has a
     * child that is, and holds only Box, Text and an `Svg` that is not
     * interactive: no control, `Client`, scroller, hover `display`, second `blur`
     * or `overflow: "hidden"` but its own. A tree holds at most 4 such Boxes, and
     * none if it holds a drawing of the engine's own (what `next(e)` may answer)
     * anywhere. It is refused in `BesidePrompt`, `AskUserQuestion`, `Ask`,
     * `Backdrop` and `Underlay`.
     *
     * @example <Box mono height={1}><Box position="absolute" blur={1.2} width={7}
     *   height={1} backgroundColor="#d97757" /><Box position="absolute">glowing
     *   </Box></Box>
     */
    blur?: number;
};

/**
 * The props of `Button`, every surface's pressable: an address, a label or
 * children, the closure a press runs, and the styles a hover overrides.
 *
 * The terminal draws `[ label ]` (when `plain`, `1: label` or the label
 * alone), a desktop a native button; a click, a `hotkey`, the chord for its
 * `action`, or Enter under the focus raises `ui.press`, its bottom `onPress`.
 */
export type ButtonProps = {
    /**
     * The element's address: `e.element` at `ui.press`, what a matcher names.
     * Defaults to the `label`, or the one string child.
     *
     * Needed where the Button holds other children and no `label`: a row's
     * text holds what changes (a count, an age), its address must not.
     *
     * Give every Button in a list its own: a surface finds one again by it
     * after a redraw, and cannot tell apart two that share it.
     */
    key?: string;
    /**
     * The text drawn on the button; or the one string child.
     *
     * Children of strings and `Text` (a chip, a dim part) are drawn in its
     * place, one press wherever on them it lands. The label then names the
     * control; absent, it is the children's text.
     *
     * With a `Box`, an `Image` or an `Svg` that is not interactive among them,
     * at any depth, the Button is a card: its children stack as a block, and an
     * absent label is their texts and `alt`s, a space apart, which may not come
     * to nothing. A desktop grows its button around the card. The terminal draws
     * no brackets and keeps one column at its left, where the focus or the
     * pointer draws a bar; `dimColor` and `hover` style the strings it holds
     * directly. VS Code and the mobile apps draw the label alone, as does every
     * surface where the card would paint nothing; a card of an `Svg` alone needs
     * a `label`, since the terminal draws no `Svg`. Any other element inside is
     * refused, as is a Box that scrolls, blurs, is `position: "absolute"`, or
     * has an offset, negative spacing or a hover `display`.
     *
     * @example
     * <Button key={id} onPress={open}>{name} <Text dimColor>2m</Text></Button>
     * @example
     * <Button key={id} plain onPress={pick}><Box flexDirection="column">
     *   <Image source={{ png }} columns={24} rows={8} alt="cover" />
     *   <Text>{name}</Text></Box></Button>
     */
    label?: string;
    /**
     * One digit (`"1"`), lowercase letter (`"w"`) or ASCII punctuation mark
     * (`"/"`) that presses it while the plugin's site holds the focus; anything
     * else, a space too, is refused.
     *
     * Its site holds it after ctrl+x tab, a click or `open({ focus })`: the band
     * or its `Pane`; never the composer, save that a bare digit in an empty one
     * answers a band Button (a survey). Shift+w is `"w"`; a mark is matched as
     * typed, so Shift+/ is `"?"` on a US layout. Two of one plugin on one
     * hotkey: the later wins. Two plugins on one hotkey: it presses neither.
     */
    hotkey?: string;
    /**
     * An engine keybinding action (`"app:cycleDiffBase"`) whose chord, as the
     * person bound it, presses this from the prompt; unknown names refused.
     *
     * Chords, or a modified key Global or an active context binds, on the
     * terminal while mounted, no dialog up and no engine handler of the action
     * mounted; a pane's over the band's over another's, then the last drawn.
     */
    action?: string;
    /**
     * Drawn without chrome: the hotkey in the accent color, a colon, the
     * label (`1: Yes`), as a survey's row reads; no `hotkey`, the label alone.
     *
     * A one-glyph label (`'\u{1F50A}'`, a speaker) is then a control by
     * itself: the focus and the pointer still invert it, `dimColor` and `hover`
     * still apply. A desktop draws its native button either way; around a card
     * (`label`) with no chrome, so the card's own Box is what shows.
     */
    plain?: true;
    /**
     * The label drawn dim at rest, as `Text`'s `dimColor`, and at full strength
     * under the pointer or the focus: a secondary control, a path in a list.
     */
    dimColor?: boolean;
    /**
     * Which button of several is the main action: `"primary"` is drawn as the
     * surface marks the one to press, `"secondary"`, and absent, as before.
     *
     * The terminal draws a primary `[ label ]` in the accent color, a desktop
     * its own primary button; `dimColor`, `hover`, the focus and the pointer
     * apply to both. `plain` wins: a plain Button draws the same either way.
     *
     * @example <Button variant="primary" onPress={save}>Save</Button>
     */
    variant?: 'primary' | 'secondary';
    /**
     * Marks the Button that closes its site. `onPress` still does the dismissing
     * and the press is raised as any Button's, but backs no prompt's `consent`.
     *
     * The terminal draws it as without the prop; a desktop draws its native
     * close control at the site's trailing edge, the label its accessible name.
     * A desktop may lay a band row that holds one out as a note, and set it aside
     * while a card of its own shows.
     *
     * @example <Button role="dismiss" onPress={close}>Dismiss</Button>
     */
    role?: 'dismiss';
    /**
     * The site's focus ring starts here when the site takes the keyboard,
     * instead of on nothing, as the DOM's `autofocus`: Enter acts on it at once.
     *
     * A pane opened with `focus`, or the person's focus chord or click, is the
     * take. Of several in one site the first drawn wins; it raises `ui.focus`,
     * origin this plugin. A ring the person has moved stays where it was put.
     */
    autoFocus?: true;
    /**
     * Label style overrides (the `Text` set) applied by the surface while the
     * nearest enclosing keyed `Box`, or given a `scope` its group, is hovered.
     *
     * No hook runs and nothing crosses to the plugin; under the pointer itself
     * the terminal inverts the button, or bars a card's left column. Refused
     * outside a keyed Box unless it names a `scope`.
     */
    hover?: TextHoverProps;
    /**
     * What the press runs, in the plugin's own environment: the bottom of the
     * `ui.press` chain. The host holds only a handle, for the drawing's life.
     *
     * Run with the `ui.press` argument as the chain above left it: `e.surface`
     * names the surface the press came from, which a copy passes on. Where it
     * does async work, returning the promise is best: the press waits for it.
     *
     * @example
     * onPress: press => $.ui.copy({ text: url, surface: press.surface })
     */
    onPress: ((e: UiPressArgument) => void) | ((e: UiPressArgument) => Promise<unknown>);
};

/**
 * The props of `Client`: which of the plugin's surface modules draws here,
 * under what key, with what data, in how much room.
 */
export type ClientProps = {
    /**
     * The instance's address within the drawing: two `Client`s of one plugin in
     * one tree take two keys. What `e.element` carries at `ui.message`.
     *
     * The engine keeps the instance (its local state, its timers) across the
     * plugin's redraws while a `Client` under this key stays in the tree.
     */
    key: string;
    /**
     * The surface module's path, a string literal relative to this file:
     * `module: "./<name>.tsx"` (or `.jsx`, `.ts`, `.js`, `.mjs`).
     *
     * Read off the source: a variable there is refused at load, as is a path
     * outside the plugin or naming no file. Its default export draws, else
     * its one PascalCase export; loaded, the tree carries the plugin's path.
     */
    module: string;
    /**
     * Plain data (JsonValue) handed to the module function; a new value on a
     * redraw reaches the running instance, its state kept.
     *
     * At most 100000 characters serialized; not a channel for closures.
     * Typed `unknown` so a matcher over a tree stays shallow.
     */
    props?: unknown;
    /**
     * Columns the instance's region takes: a count, or a percentage of the
     * parent. Absent, the region is as wide as what the module draws.
     */
    width?: number | string;
    /**
     * Rows the instance's region takes: a count, or a percentage of the parent.
     * Absent, the region is as tall as what the module draws.
     */
    height?: number | string;
    /**
     * How the region grows into free room along the parent's direction, as a
     * Box's `flexGrow`.
     */
    flexGrow?: number;
    /**
     * Starts the focus ring of a pane seated `"full"` here: once the pane has
     * the window, the module's `onKey` hears the keys with no click.
     *
     * It raises `ui.focus` as a Button's does. Without it the Client is still a
     * stop of that ring (Tab, `$.ui.focus` by `key`) once it listens for keys.
     * In any other seat or site it is ignored, and on the terminal a click alone
     * gives the keys. The desktop app reads it too, where supported.
     *
     * @example
     * <Client key="board" module="./board.tsx" flexGrow={1} autoFocus />
     */
    autoFocus?: true;
};

/**
 * The props of `Code`, source text every surface draws with the engine's own
 * highlighter: coloured tokens, a line gutter on request, or a unified diff.
 *
 * A leaf: no children. `source` is the element's data as a string is a
 * Text's, free of control characters the same way; the colour
 * on screen is the engine's, never the plugin's.
 */
export type CodeProps = {
    /**
     * The text drawn: source code, or under `format: 'diff'` one or more
     * unified-diff hunks.
     *
     * Of any length, one drawing drawing 100000 characters in all; tab and
     * newline its only control characters. A diff cut mid-hunk does not parse.
     */
    source: string;
    /**
     * A highlighter language id or alias (`typescript`, `ts`, `py`), a
     * plugin-contributed grammar's included.
     *
     * Absent, the language is inferred from `path`; when neither resolves,
     * the text is drawn plain.
     */
    language?: string;
    /**
     * A file path the language is inferred from when `language` is absent:
     * its extension or name, else a shebang on the first line.
     *
     * Drawn nowhere and never read: nothing touches the disk.
     */
    path?: string;
    /**
     * The 1-based number of the first line of `source`: present, a dim
     * right-aligned gutter numbers the lines from it; absent, no gutter.
     *
     * Ignored under `format: 'diff'`, whose hunks carry their own numbers.
     */
    startLine?: number;
    /**
     * `'source'` (the default) draws `source` as code; `'diff'` reads it as
     * unified-diff hunks and draws gutters, markers, add and remove colouring.
     *
     * A hunk is `@@ -a,b +c,d @@` then ` `, `+` or `-` lines; a `---`/`+++`
     * pair and `\ No newline at end of file` are read past. A source that
     * parses as no hunks is drawn as plain code, unnumbered; the log says so.
     */
    format?: 'source' | 'diff';
    /**
     * What a line wider than the room does, in Text's `wrap` vocabulary:
     * `'wrap'` (the default) continues it on rows under the gutter.
     *
     * `'truncate-end'` cuts it at the edge with an ellipsis; Text's other
     * spellings are refused, since a gutter leaves them no sense here.
     */
    wrap?: 'wrap' | 'truncate-end';
};

/**
 * What a prop that paints may hold: a theme key, which follows the person's
 * theme, or any other string, a raw color (a name such as `"red"`, or hex).
 *
 * The keys are named so that an editor lists them; every string is
 * admitted. What a surface draws for one it does not know is its own.
 */
export type Color = ThemeKey | (string & {});

/**
 * The `children` field every element constructor's props carry, appended
 * beside its own props type: one child, or a list that may nest.
 *
 * JSX types a lone child as the child itself (`<Text dimColor>done</Text>`
 * passes the string, `<Text>{count}</Text>` the number), and a mapped list
 * beside a sibling as a nested list (`<Box>{rows.map(row)}<Text>ok</Text>`).
 */
export type ElementChildren = {
    children?: RenderChildren;
};

/**
 * An element as `$.ui.resolve(e)` hands it out: a constructor from props to
 * the frozen plain-data element, `children` among the props as JSX passes.
 *
 * `const { Box } = $.ui.resolve(e)` then `<Box gap={1}>...</Box>` compiles to
 * `h(Box, { gap: 1 }, ...children)`, and `h` calls a function tag with its
 * props, so the table's constructors are the JSX tags.
 */
export type ElementConstructor<P> = (props: P & ElementChildren) => RenderElement;

/**
 * Each surface's primitive tags and their prop types, by `e.surface`, for
 * the surfaces the plugin was compiled against.
 *
 * A surface declares its own three (jsx, elements, components): an interface,
 * so one not listed here adds its table by declaration merging. With the
 * surface fixed, that table exactly; with none fixed, only what all share.
 *
 * @remarks On a surface unknown at compile time, an element it doesn't know
 *   renders as a fragment. A surface that attaches again replaces all three.
 * @example
 * declare module "claude-code" { interface Elements { slack: SlackTable } }
 */
export interface Elements {
    /**
     * The terminal's, drawn with Ink: the ten every surface here carries and
     * `Client`.
     *
     * The one surface with `Raster`, and the one without `Svg`.
     */
    terminal: {
        Box: ElementConstructor<BoxProps>;
        Text: ElementConstructor<TextProps>;
        Button: ElementConstructor<ButtonProps>;
        Input: ElementConstructor<InputProps>;
        Select: ElementConstructor<SelectProps>;
        Link: ElementConstructor<LinkProps>;
        Code: ElementConstructor<CodeProps>;
        Markdown: ElementConstructor<MarkdownProps>;
        Progress: ElementConstructor<ProgressProps>;
        /**
         * A region one of the plugin's surface modules draws (ClientModule), named
         * by `module`: a string literal, the module's path relative to this file.
         *
         * The engine reads the surface module off the hooks module's source
         * before anything runs, so a variable, a template with a substitution or
         * a computed path as `module` is refused at load, naming the line.
         */
        Client: ElementConstructor<ClientProps>;
        Raster: ElementConstructor<RasterProps>;
        Image: ElementConstructor<ImageProps>;
    };
    /**
     * Claude Code Desktop's: the ten every surface here carries, `Svg`,
     * `Client` and `Shader`.
     */
    desktop: {
        Box: ElementConstructor<BoxProps>;
        Text: ElementConstructor<TextProps>;
        Button: ElementConstructor<ButtonProps>;
        Input: ElementConstructor<InputProps>;
        Select: ElementConstructor<SelectProps>;
        Svg: ElementConstructor<SvgProps>;
        Link: ElementConstructor<LinkProps>;
        Code: ElementConstructor<CodeProps>;
        Markdown: ElementConstructor<MarkdownProps>;
        Progress: ElementConstructor<ProgressProps>;
        Client: ElementConstructor<ClientProps>;
        Shader: ElementConstructor<ShaderProps>;
        Image: ElementConstructor<ImageProps>;
    };
    /**
     * An app is sent an `Input` or `Select` only if it named it in `draws` on
     * its `ui_attach`, and an empty Box otherwise; a `Progress` the same way, and
     * its Box and Text otherwise. A hook cannot tell which the app got.
     *
     * On a tool row (`ToolUse`) in mobile apps, a `borderStyle` or
     * `backgroundColor` on the Box that holds the row and something else asks for
     * a card under the row;
     * otherwise a tree that keeps the row usually draws as one quiet line under
     * it, with the rest behind a tap, so plain Text suits a small status.
     */
    mobile: {
        Box: ElementConstructor<BoxProps>;
        Text: ElementConstructor<TextProps>;
        Button: ElementConstructor<ButtonProps>;
        Input: ElementConstructor<InputProps>;
        Select: ElementConstructor<SelectProps>;
        Svg: ElementConstructor<SvgProps>;
        Link: ElementConstructor<LinkProps>;
        Code: ElementConstructor<CodeProps>;
        Markdown: ElementConstructor<MarkdownProps>;
        Progress: ElementConstructor<ProgressProps>;
        Shader: ElementConstructor<ShaderProps>;
        Image: ElementConstructor<ImageProps>;
    };
    /**
     * The desktop's table without `Client`: a remote `Client`'s module, presses
     * and posts (ui_client_module, ui_client_press, ui_message) name no surface.
     *
     * They are the desktop's alone until those asks name a surface, no limit of
     * the editor's webview. Nor has it `Shader`, since it draws no backdrop.
     */
    vscode: {
        Box: ElementConstructor<BoxProps>;
        Text: ElementConstructor<TextProps>;
        Button: ElementConstructor<ButtonProps>;
        Input: ElementConstructor<InputProps>;
        Select: ElementConstructor<SelectProps>;
        Svg: ElementConstructor<SvgProps>;
        Link: ElementConstructor<LinkProps>;
        Code: ElementConstructor<CodeProps>;
        Markdown: ElementConstructor<MarkdownProps>;
        Progress: ElementConstructor<ProgressProps>;
        Image: ElementConstructor<ImageProps>;
    };
}

/**
 * The props of `Image`, every surface's picture leaf: pixels over a box of
 * cells where the terminal can (kitty and Ghostty, or iTerm2 3.5 and
 * later for `png` and `rgba` bytes under fullscreen rendering; inside tmux
 * too, for bytes only, with tmux's `allow-passthrough` and `focus-events`
 * on), the `alt` elsewhere.
 *
 * A desktop draws `png` and `rgba` bytes as a still picture, fitted in the box
 * and centred. It draws the `alt` for a `file` or `shm` source, a PNG over
 * 4096 pixels a side or not whole, and in a cloud session; under Remote
 * Control a remote viewer gets the `alt`, the local window the picture. VS
 * Code and the mobile apps always draw the `alt`.
 *
 * A leaf: no children, `hover` or `onPress`; on the terminal the cells are
 * text, so the picture scrolls and clips as a word does. Drawn again with
 * another `source` it is replaced in place; keyed, `$.ui.blit` swaps it at the
 * terminal's frame rate.
 *
 * @example const { bytes } = await $.fs.read('chart.png', { as: 'bytes' })
 * <Image source={{ png: bytes.toBase64() }} columns={40} rows={12} alt="p95" />
 * @example <Image key="view" source={{ shm: '/tb-7', format: 'rgb', width: 960,
 *   height: 600 }} columns={80} rows={25} alt="the page" />
 */
export type ImageProps = {
    /**
     * The element's address within the drawing: what `$.ui.blit` names to swap.
     *
     * Unique among the Images of one tree; absent, only a redraw changes it.
     */
    key?: string;
    /**
     * The picture (ImageSource): `{ png }` or `{ rgba, width, height }` bytes,
     * or `{ file, format }` / `{ shm, format, width, height }` read here.
     */
    source: ImageSource;
    /** How many columns wide, 1 to 255, as a Box's `width` counts them; the
     * terminal scales the picture to fill the box, a desktop keeps its aspect. */
    columns: number;
    /**
     * How many rows tall, 1 to 255, as a Box's `height` counts them.
     */
    rows: number;
    /**
     * What the picture says, drawn dim in its place where the picture cannot
     * be (and read by a screen reader); required, may be a single space.
     */
    alt: string;
};

/**
 * The picture an `Image` shows: base64 bytes the plugin holds (at most 2 MiB
 * decoded, which also bounds a whole tree's Images together), or the name of
 * a file or POSIX shared-memory object it does not.
 *
 * A name is one another process on this machine wrote; the terminal, running
 * as the person, opens, reads and decodes it itself, so no pixel crosses `$`
 * and the engine never touches it. One it will not read (not a regular file,
 * under `/proc`, `/sys` or `/dev`, gone, across ssh) draws a blank box, its
 * words in the debug log; it unlinks a shared-memory object once read, so
 * each frame is a fresh one. On the terminal a source equal to the last drawn
 * sends nothing; `generation` makes new content under an unchanged name a new
 * source.
 *
 * @example { rgba: pixels.toBase64(), width: 64, height: 32 }
 * @example { file: '/dev/shm/frame-3.rgba', format: 'rgba', width: 640,
 *   height: 400 }
 * @example { shm: '/tb-view-2', format: 'rgb', width: 1280, height: 720 }
 */
export type ImageSource = {
    /**
     * A whole PNG file, base64.
     */
    png: string;
} | {
    /**
     * `width * height` RGBA pixels, 4 bytes each, base64.
     */
    rgba: string;
    /**
     * Pixels per row, 1 to 2048.
     */
    width: number;
    /**
     * Rows of pixels, 1 to 2048.
     */
    height: number;
} | {
    /**
     * The absolute path of a regular file holding a whole PNG, at most
     * 3072 bytes of path; read by the terminal, left in place.
     */
    file: string;
    /**
     * The file is a whole PNG; the terminal decodes it and sizes it itself.
     */
    format: 'png';
    /**
     * A whole number that changes when the file's content does under the
     * same path, so a redraw reads it again; absent, the path alone tells.
     */
    generation?: number;
} | {
    /**
     * The absolute path of a regular file of `width * height` raw pixels, at
     * most 3072 bytes of path; read by the terminal, left in place.
     *
     * On Linux a file under `/dev/shm` is memory.
     */
    file: string;
    /**
     * `rgba`, 4 bytes a pixel, or `rgb`, 3.
     */
    format: 'rgba' | 'rgb';
    /**
     * Pixels per row, 1 to 4096.
     */
    width: number;
    /**
     * Rows of pixels, 1 to 4096.
     */
    height: number;
    /**
     * A whole number that changes when the file's content does under the
     * same path, so a redraw reads it again; absent, the path alone tells.
     */
    generation?: number;
} | {
    /**
     * The name of a POSIX shared-memory object of `width * height` raw
     * pixels: `/` then up to 254 of `A-Z a-z 0-9 . _ -` (macOS takes 30).
     *
     * The terminal unlinks it after reading, so a name feeds one Image
     * drawn once and is never sent again on a redraw; POSIX terminals only.
     */
    shm: string;
    /**
     * `rgba`, 4 bytes a pixel, or `rgb`, 3.
     */
    format: 'rgba' | 'rgb';
    /**
     * Pixels per row, 1 to 4096.
     */
    width: number;
    /**
     * Rows of pixels, 1 to 4096.
     */
    height: number;
    /**
     * A whole number that changes when a fresh object reuses a name, so a
     * redraw reads it again; absent, the name alone tells.
     */
    generation?: number;
};

/**
 * The props of `Input`, every surface's text field: an address, optional
 * texts, and the closures a change and a submit run. A leaf.
 *
 * One line, or with `rows` several. Focused through the same ring as `Button`
 * (`abovePrompt:focus`); there printable keys reach it and Esc returns them,
 * short of a `ui.key` hook taking one. A change and Enter raise `ui.input`.
 *
 * On the terminal it wraps at its site's width, or inside the Box that holds
 * it where that has a `width` in cells. In a pane with a scrolling Box, one
 * line wraps onto a third of the pane's rows at most.
 */
export type InputProps = {
    /**
     * The element's address: `e.element` at `ui.input`, what a matcher names.
     */
    key: string;
    /**
     * Text drawn before the field.
     */
    label?: string;
    /**
     * Text drawn dim in an empty field.
     */
    placeholder?: string;
    /**
     * The text the field holds when drawn; the person's typing replaces it
     * until the hook draws another.
     */
    value?: string;
    /**
     * What Enter does, in a word or two, drawn beside the field while it has
     * focus (`send`). Defaults to `submit`.
     */
    submitLabel?: string;
    /**
     * How many lines tall the field is, a whole number of at least 1; from 2
     * it holds several lines, as the DOM's `<textarea rows>`. Defaults to 1.
     *
     * Drawn that tall whatever it holds, its site's window at most; a longer
     * text scrolls within. Enter submits; a newline is typed as in the prompt
     * box. Up and Down walk its rows, then go to the element before or after.
     */
    rows?: number;
    /**
     * The site's focus ring starts here when the site takes the keyboard,
     * instead of on nothing, as the DOM's `autofocus`: Enter acts on it at once.
     *
     * A pane opened with `focus`, or the person's focus chord or click, is the
     * take. Of several in one site the first drawn wins; it raises `ui.focus`,
     * origin this plugin. A ring the person has moved stays where it was put.
     */
    autoFocus?: true;
    /**
     * Runs on every change of the text, in the plugin's own environment: the
     * bottom of a `ui.input` chain of kind `change`.
     *
     * The text is whole, its lines joined by `\n`.
     */
    onInput?: (value: string, e: UiInputArgument) => void;
    /**
     * Runs on Enter with the text, in the plugin's own environment: the bottom
     * of a `ui.input` chain of kind `submit`. No model turn unless it asks one.
     *
     * The text is whole, newlines kept and nothing trimmed.
     */
    onSubmit: (value: string, e: UiInputArgument) => void;
};

/**
 * The props of `Link`, a hyperlink every surface draws: an OSC 8 span on the
 * terminal (else its text then the URL in dim), an anchor on desktop.
 *
 * An inline element: its children are the text, strings and inline
 * elements; absent children the `label`, absent both the URL. What `href`
 * spells is the plugin's own; what a click opens is the surface's.
 */
export type LinkProps = {
    /**
     * Where the link goes, as written: any scheme, host and port; at most
     * 2048 characters once what a terminal acts on is percent-encoded.
     *
     * A blank or no string, and on a remote surface anything but the
     * `https:` URL its wire promises: the text is drawn plain, and said so;
     * the tree stands. A click opens what the terminal, or the surface, opens.
     */
    href: string;
    /**
     * The text drawn when the element has no children; absent both, the URL
     * itself is the text.
     */
    label?: string;
};

/**
 * What a `Markdown` carries across the boundary: its address, text, dimness
 * and which links it answers; `onLinkPress` stays behind, a `press` instead.
 */
export type MarkdownLeafProps = {
    /**
     * The element's address: what `e.element` carries and what a matcher
     * names; present whenever the element carries a `press`.
     */
    key?: string;
    /**
     * The markdown drawn, checked as a Text's string is.
     */
    text: string;
    /**
     * The whole block dim, as `Text`'s `dimColor`; absent draws as false.
     */
    dimColor?: boolean;
    /**
     * Which links a press belongs to, by `href` as written; absent, with a
     * `press`, every link drawn. Compared with the pressed target only.
     */
    pressableLinks?: readonly string[];
};

/**
 * The props of `Markdown`, a block of markdown every surface draws as it
 * draws an assistant reply's text: its own renderer, links, tables, fences.
 *
 * A leaf: no children. `text` is the element's data as a `Text`'s string is,
 * checked the same way. With `onLinkPress` the links it draws are the
 * plugin's to answer: a press on one raises `ui.press` addressed to `key`.
 */
export type MarkdownProps = {
    /**
     * The element's address: `e.element` at `ui.press`, what a matcher names.
     * Required with `onLinkPress`, since a press needs one; else optional.
     */
    key?: string;
    /**
     * The markdown drawn, as an assistant reply would write it; a `<context>`
     * block, hidden in a reply's own text, is drawn here as written.
     *
     * Of any length (one drawing draws 100000 characters in all), tab and
     * newline its only control characters; a link not `https:`, `http:` or
     * `file:` draws as text. The terminal refuses it by the question dialog.
     */
    text: string;
    /**
     * The whole block dim, as `Text`'s `dimColor`: a thought, an aside.
     */
    dimColor?: boolean;
    /**
     * What a press on a link in `text` runs, in the plugin's own environment:
     * the bottom of a `ui.press` chain whose `e.link` names the link.
     *
     * A press is a plain single click where the surface reports clicks (the
     * fullscreen terminal): it opens nothing and lands once no double-click
     * followed; a ctrl, alt or terminal-kept cmd click opens it as before.
     * Where it does async work, returning the promise is best, as for `onPress`.
     */
    onLinkPress?: ((link: PressedLink, e: UiPressArgument) => void) | ((link: PressedLink, e: UiPressArgument) => Promise<unknown>);
    /**
     * Which links in `text` a press belongs to, by `href` as the markdown
     * writes it; absent, every link drawn. Only with `onLinkPress`.
     *
     * A link left out keeps the surface's own behaviour. At most 256 entries
     * of at most 2048 characters, compared with the pressed link's target;
     * none where the drawing has no room left for them.
     */
    pressableLinks?: readonly string[];
};

/**
 * How hard a request asks the model to think, by the levels the engine and
 * `turn.step` name: `low` to `max`, `xhigh` between `high` and `max`.
 *
 * A model that takes no effort setting is sent none, whatever is asked.
 */
export type ModelEffort = 'low' | 'medium' | 'high' | 'xhigh' | 'max';

/**
 * What one model call cost, as the API counted it: the four token counts in
 * the API's spelling, summed over the call's responses when it made several.
 *
 * The one shape every place that reports a call's cost uses:
 * `$.model.complete`'s result on every arm and `$.model.fork`'s on each arm
 * where a request was made (ModelCompleteResult), `session.compact`'s result
 * when core ran the summarizer, `turn.step` and `turn.complete` (TurnUsage,
 * which adds the `model` that answered), and the context breakdown's
 * `apiUsage` (the live window's last response). All four counts are always
 * present; a count the response left out reads as zero.
 *
 * These are token counts: dollars a mod works out from them are an estimate
 * too, not the bill (SessionCost).
 *
 * @example
 * const r = await $.model.complete(ask); if (r.isAnswered) spend(r.usage)
 */
export type ModelUsage = {
    /**
     * Uncached input tokens the call was answered over: the part of the
     * prompt neither read from nor written to the prompt cache.
     */
    input_tokens: number;
    /**
     * Tokens the call generated.
     */
    output_tokens: number;
    /**
     * Input tokens the prompt cache served.
     *
     * On a fork, how much of the main thread's transcript the cache still
     * held: near zero, the fork paid for the whole prefix (the entry had
     * lapsed, the model changed since it was made, or the fork's `effort`
     * could not ride its own message: ModelForkRequest).
     */
    cache_read_input_tokens: number;
    /**
     * Input tokens the call wrote to the prompt cache.
     */
    cache_creation_input_tokens: number;
};

/**
 * Whose element: the plugin whose hook drew it, stamped by the runtime as the
 * tree leaves it; a Box's or Text's `group`, a Client's or Raster's own.
 *
 * A Button's `press` names its plugin the same way, beside its handle. Two
 * plugins under one `hover.scope` string never share a group.
 */
export type PluginStamp = {
    plugin: string;
};

/**
 * The link a press landed on: one a `Markdown` drew, pressed where the
 * surface reports presses (a plain click in the fullscreen terminal).
 *
 * What the surface knows of the cell pressed, not which occurrence: two
 * links written with one target read the same here.
 */
export type PressedLink = {
    /**
     * The link's target as the surface drew it: for an `https:` link, the
     * href as the markdown wrote it.
     */
    href: string;
};

/**
 * The props of `Progress`, how far along a task is. A leaf: no children.
 *
 * Use it for a task moving toward done. For a level that is not heading
 * anywhere, such as usage against a limit, draw a bar of Boxes instead. The
 * `ToolProgress` render site is unrelated.
 */
export type ProgressProps = {
    /**
     * What is being done, drawn and read out by a screen reader. Not blank.
     */
    label: string;
    /**
     * From 0 to `max`. Absent or not finite, the task is running with no known
     * end, and a terminal pane draws a spinner. Past either end it draws as that end.
     */
    value?: number;
    /**
     * Where `value` ends. Absent, 1. Zero or less, or not finite, makes no
     * fraction, so the task draws as running.
     */
    max?: number;
    /**
     * The figure as a person reads it, such as `412 of 900`. Absent, a surface
     * draws the whole percent, or says the task is running.
     */
    valueText?: string;
    /**
     * The fill, as Box's `backgroundColor` takes it, or the terminal's spinner and
     * its label. Absent, the surface's own.
     */
    color?: Color;
};

/**
 * The props of `Raster`, the terminal surface's cell-grid leaf: a fixed box
 * of cells, each a glyph, a foreground and a background, packed in `cells`.
 *
 * A leaf: no children, `hover` or `onPress` yet; repainted in place by
 * `$.ui.blit`. Terminal only for now (elsewhere a fragment); its palette
 * paints 1024 distinct color pairs at once and the rest as their nearest.
 */
export type RasterProps = {
    /**
     * The element's address within the drawing: what `$.ui.blit` names to
     * repaint it, unique among the Rasters of one tree.
     */
    key: string;
    /**
     * How many terminal columns wide, 1 to 512; the site clips what its body
     * cannot show.
     */
    columns: number;
    /**
     * How many terminal rows tall, 1 to 256.
     */
    rows: number;
    /**
     * Every cell, row-major: standard padded base64 of `columns * rows`
     * little-endian u32 triplets `[codePoint, foreground, background]`.
     *
     * A code point is one printable width-1 BMP character (blocks, box drawing,
     * braille too), or the tree is refused naming the cell's index; a color is
     * `0x00RRGGBB`, or `0x01000000` (bit 24 alone) for the terminal's default.
     *
     * @example const words = Uint32Array.of(0x2588, 0xff8800, 0x01000000)
     * const cells = new Uint8Array(words.buffer).toBase64() // one orange cell
     */
    cells: string;
};

/**
 * What an element takes as `children`, as JSX passes them: a node, a number
 * (drawn as its string), a value the factory drops, or a list that may nest.
 *
 * `false`, `null` and `undefined` are dropped, so `{ok && <Text>hi</Text>}`
 * and `{n > 0 ? <Text>{n}</Text> : null}` type; a mapped list beside a
 * sibling nests. The element holds the flat, normalized list of RenderNode.
 */
export type RenderChildren = RenderNode | number | boolean | null | undefined | readonly RenderChildren[];

/**
 * Everything `ui.render` can draw: one name per component that has a render
 * site; a matcher narrows on it.
 *
 * The permission dialog's input and answers are drawn by the engine alone,
 * since its answer authorises an action; a plugin draws above them at `Ask`.
 * `Pane` is a component whose instances a plugin opens (`$.ui.open`), `Placed`
 * another (`$.ui.place`), and `Backdrop` the one a plugin sets
 * (`$.theme.set`), drawn behind the conversation by the desktop and mobile
 * apps alone. `AbovePromptList` is the band's arrangement of its `AbovePrompt`
 * rows, `BesidePromptList` the same of the `BesidePrompt` cells. `ContextMenu`
 * is asked as the person opens the menu on a transcript row, and holds the
 * rows a plugin adds to it. `Underlay` is drawn under the terminal's
 * fullscreen interface, and `UnderlayList` orders its layers.
 */
export type RenderComponent = 'AskUserQuestion' | 'Ask' | 'UserMessage' | 'AssistantMessage' | 'CodeBlock' | 'ToolUse' | 'ToolResult' | 'ToolGroup' | 'ToolProgress' | 'CommandOutput' | 'Spinner' | 'TurnDuration' | 'InfoNotice' | 'Welcome' | 'SessionMode' | 'PromptHint' | 'StatusLine' | 'Placeholder' | 'AbovePrompt' | 'AbovePromptList' | 'BesidePrompt' | 'BesidePromptList' | 'AgentRow' | 'CommandRow' | 'ContextMenu' | 'Pane' | 'Placed' | 'Backdrop' | 'Underlay' | 'UnderlayList';

/**
 * What a render hook returns, and what `next(e)` resolves to: a plain-data
 * tree of elements (a Box or Text is a StyledElement), strings as children.
 *
 * Props are an allowlisted subset of Ink's Box/Text props (the ones
 * ElementProps declares); a tree with any other prop fails validation as a
 * whole and the engine's own component is drawn, its props as handed down.
 */
export type RenderElement = StyledElement<'Box', BoxHoverProps> | StyledElement<'Text', TextHoverProps> | {
    /**
     * A button, on every surface: `[ label ]` on the terminal, a native
     * button on a desktop; a press raises `ui.press` (`e.element` the key).
     *
     * Built by `<Button>` or the table's `t.Button`. The `onPress` closure
     * stays in the plugin's own environment under `press.handle`; the host
     * holds the handle for the lifetime of the drawing.
     */
    type: 'Button';
    props: {
        /**
         * The element's address: what `e.element` carries and what a matcher
         * names (`{ element: "explain" }`).
         */
        key: string;
        /**
         * The text drawn on the button; where it holds `children`, the name
         * of the control, which a surface that draws no children draws.
         */
        label: string;
        /**
         * One digit (`"1"`), lowercase letter (`"w"`) or ASCII punctuation
         * mark (`"/"`) that presses it while the plugin's site holds the
         * focus; anything else, a space too, is refused.
         *
         * The band after ctrl+x tab or a click, a focused `Pane`: on keydown,
         * lowercased; never from the composer, save a bare digit in an empty
         * one pressing a band Button. Two of one plugin on one hotkey: the
         * later wins. Two plugins on one hotkey: it presses neither.
         */
        hotkey?: string;
        /**
         * An engine keybinding action (`"app:cycleDiffBase"`) whose chord
         * presses the Button from the prompt; an unknown name is refused.
         *
         * Chords, or a modified key Global or an active context binds, on
         * the terminal while mounted, no dialog up, no engine handler of it
         * mounted; a pane's over the band's over another's, the last drawn.
         */
        action?: string;
        /**
         * Drawn without chrome: the hotkey in the accent color, a colon,
         * then the label (`1: Yes`); without a `hotkey`, the label alone.
         *
         * The focus still inverts it. In JSX the label may be the one string
         * child (`<Button hotkey="1" plain onPress={...}>Yes</Button>`); the
         * key defaults to the label.
         */
        plain?: true;
        /**
         * The label dim at rest, as `Text`'s `dimColor`, and at full strength
         * under the pointer or the focus; absent draws as false.
         */
        dimColor?: TextProps['dimColor'];
        /**
         * `"primary"` marks the main action of several, drawn as the surface
         * marks the one to press; `"secondary"`, and absent, draw as before.
         *
         * The terminal draws a primary in the accent color; `plain` wins over
         * it. Carried to every surface as written, never filled in.
         *
         * @example { key: 'save', label: 'Save', variant: 'primary' }
         */
        variant?: ButtonProps['variant'];
        /**
         * `"dismiss"` marks the Button that closes its site (ButtonProps):
         * the terminal draws it as without, a desktop its close control.
         *
         * Carried to every surface as written, never filled in.
         *
         * @example { key: 'dismiss', label: 'Dismiss', role: 'dismiss' }
         */
        role?: ButtonProps['role'];
        /**
         * The site's ring starts on this element when the site takes the
         * keyboard; the first drawn of several. Absent draws as before.
         */
        autoFocus?: true;
    };
    /**
     * Where the handler lives: the plugin whose hook drew the element, and
     * the handle its environment keeps the `onPress` closure under.
     *
     * The runtime stamps the plugin as the tree leaves that hook.
     */
    press: {
        plugin: string;
        handle: number;
    };
    /**
     * Label style overrides (the Text set) the surface applies while the
     * nearest keyed Box, or the group `scope` names, is hovered; plain data.
     */
    hover?: TextHoverProps;
    /**
     * What is drawn in the label's place, all of it one pressable: strings
     * and `Text` (a chip, a dim part), or a card of those with `Box`, `Image`
     * and a still `Svg` (ButtonProps `label` says what is refused).
     *
     * Absent for a Button of a label alone, drawn as it always was.
     */
    children?: RenderNode[];
} | {
    /**
     * A text field on every surface, of one line or of `rows`; a change and
     * Enter raise `ui.input` (`e.element`, `e.kind`, `e.value` the text).
     *
     * Built by `<Input>` or the table's `t.Input`. The `onInput` and
     * `onSubmit` closures stay in the plugin's own environment under
     * `press.handle`, held as a Button's is. A leaf: no children.
     */
    type: 'Input';
    props: {
        /**
         * The element's address: what `e.element` carries and what a matcher
         * names (`{ element: "reply" }`).
         */
        key: string;
        /**
         * Text drawn before the field.
         */
        label?: string;
        /**
         * Text drawn dim in an empty field.
         */
        placeholder?: string;
        /**
         * The text the field holds when drawn.
         */
        value?: string;
        /**
         * What Enter does, drawn beside the field while it has focus.
         */
        submitLabel?: string;
        /**
         * How many lines tall the field is; from 2 it holds several lines.
         * Absent is one.
         */
        rows?: number;
        /**
         * The site's ring starts on this element when the site takes the
         * keyboard; the first drawn of several. Absent draws as before.
         */
        autoFocus?: true;
    };
    /**
     * Where the handlers live: the plugin whose hook drew the element, and
     * the handle its environment keeps the closures under.
     *
     * The runtime stamps the plugin as the tree leaves that hook.
     */
    press: {
        plugin: string;
        handle: number;
    };
    children?: undefined;
} | {
    /**
     * A one-of-several picker on every surface; a pick raises `ui.select`
     * (`e.element` the key, `e.value` the option's value).
     *
     * Built by `<Select>` or the table's `t.Select`. The `onSelect` closure
     * stays in the plugin's own environment under `press.handle`, held as
     * a Button's is. A leaf: no children.
     */
    type: 'Select';
    props: {
        /**
         * The element's address: what `e.element` carries and what a matcher
         * names (`{ element: "peer" }`).
         */
        key: string;
        /**
         * Text drawn before the current value.
         */
        label?: string;
        /**
         * What can be picked, in the order drawn: each a value and the text
         * drawn for it.
         */
        options: readonly SelectOption[];
        /**
         * Which option is selected when drawn.
         */
        value?: string;
        /**
         * The site's ring starts on this element when the site takes the
         * keyboard; the first drawn of several. Absent draws as before.
         */
        autoFocus?: true;
    };
    /**
     * Where the handler lives: the plugin whose hook drew the element, and
     * the handle its environment keeps the closure under.
     *
     * The runtime stamps the plugin as the tree leaves that hook.
     */
    press: {
        plugin: string;
        handle: number;
    };
    children?: undefined;
} | {
    /**
     * A hyperlink every surface draws: an OSC 8 span on the terminal (its
     * text then the URL in dim where unsupported), an anchor on desktop.
     *
     * Inline: its children are the text, strings and inline elements;
     * absent children the label, absent both the URL. `href` is drawn as
     * written; one that is no string draws the text plain.
     */
    type: 'Link';
    props: LinkProps;
    children?: RenderNode[];
} | {
    /**
     * Source code every surface draws with the engine's highlighter, tokens
     * coloured by language; under `format: 'diff'`, unified-diff hunks.
     *
     * A leaf: a dim gutter numbers the lines from `startLine`; a diff has
     * both gutters, markers, add and remove backgrounds. `source` is
     * checked as a Text's string is, or the tree is refused.
     */
    type: 'Code';
    props: CodeProps;
    children?: undefined;
} | {
    /**
     * A block of markdown every surface draws as it draws an assistant
     * reply's text: its own renderer, theme, hyperlinks and highlighting.
     *
     * Built by `<Markdown>` or the table's `t.Markdown`. A leaf: `text` is
     * checked as a Text's string is, or the tree is refused. Without a
     * `press` its links are the surface's own, opened as it opens links.
     */
    type: 'Markdown';
    props: MarkdownLeafProps;
    /**
     * Whose `key` it is, set by the engine on a keyed one as the tree
     * leaves its hook, as a Box's `part` is.
     */
    part?: PluginStamp;
    children?: undefined;
} | {
    /**
     * A `Markdown` whose plugin answers the links it drew (`onLinkPress`):
     * a press on one raises `ui.press` with `e.link`, the surface opens none.
     */
    type: 'Markdown';
    props: MarkdownLeafProps;
    /**
     * Where the `onLinkPress` handler lives: the plugin whose hook drew
     * the element, and the handle its environment keeps the closure under.
     *
     * The runtime stamps the plugin as the tree leaves that hook.
     */
    press: {
        plugin: string;
        handle: number;
    };
    children?: undefined;
} | {
    /**
     * A region one of the plugin's SURFACE MODULES, named by path, draws and
     * handles input for on the drawing thread, without `$` (ClientModule).
     *
     * `Client` from the table. One instance per plugin, drawing and `key`
     * lives while the node stays in the tree, and talks to the plugin's
     * hooks through `ui.message`. The desktop carries it as data.
     */
    type: 'Client';
    props: ClientProps;
    /**
     * Whose surface module `props.module` names: the plugin whose hook
     * drew the element, stamped by the runtime as the tree leaves it.
     */
    client: {
        plugin: string;
    };
    children?: undefined;
} | {
    /**
     * A vector drawing, the remote surfaces' alone: the SVG markup is the
     * element's data, drawn in an isolated box, off the page.
     *
     * A leaf: hooks above wrap or replace it whole, nothing reaches inside;
     * a press other plugins should see goes on an enclosing Button. On a
     * surface whose table lacks it the tree is refused.
     */
    type: 'Svg';
    props: SvgProps;
    children?: undefined;
} | {
    /**
     * A `Backdrop`'s scene played on the GPU, over the one `Svg` that shows
     * wherever it does not play (ShaderProps).
     */
    type: 'Shader';
    props: ShaderProps;
    /**
     * Whose file `props.module` names: the plugin whose hook drew the
     * element, stamped by the runtime as the tree leaves it.
     */
    shader?: PluginStamp;
    children?: RenderNode[];
} | {
    /**
     * How far along a task is, or that it is still running. Hooks above wrap
     * it, replace it or rewrite its props. A mobile client that names it in
     * `draws` is sent this node; any other client, on any surface, gets its
     * Box and Text. A surface module cannot draw one.
     */
    type: 'Progress';
    props: ProgressProps;
    children?: undefined;
} | {
    /**
     * A grid of terminal cells, the terminal surface's alone: each cell a
     * glyph, a foreground and a background, packed in `props.cells`.
     *
     * A leaf, one node however many cells; hooks above wrap or replace it
     * whole. A mounted one is repainted in place by its plugin's
     * `$.ui.blit`. On a surface whose table lacks it the tree is refused.
     */
    type: 'Raster';
    props: RasterProps;
    /**
     * Whose Raster: the plugin whose hook drew the element, stamped by the
     * runtime as the tree leaves it; the one plugin whose blit reaches it.
     */
    raster: {
        plugin: string;
    };
    children?: undefined;
} | {
    /**
     * A picture, on every surface: `props.source` drawn in a box of cells
     * where the surface can, `props.alt` where it cannot (ImageProps).
     *
     * A leaf: hooks above wrap or replace it whole; a press other plugins
     * should see goes on an enclosing Button; keyed, its plugin's
     * `$.ui.blit` swaps it on the terminal.
     */
    type: 'Image';
    props: ImageProps;
    /**
     * Whose Image: the plugin whose hook drew the element, stamped by the
     * runtime as the tree leaves it; the one plugin whose blit reaches it.
     */
    image: {
        plugin: string;
    };
    children?: undefined;
} | {
    /**
     * The component core draws itself, with the props held under `ref`.
     */
    type: 'engine';
    /**
     * Which drawing: the number core answered from `next(e)`, under which
     * it holds the props it received; 0, as any number `next` did not hand
     * this hook, draws the props as this hook received them.
     */
    ref: number;
};

/**
 * A node of a render tree: an element, or a string (text).
 */
export type RenderNode = RenderElement | string;

/**
 * The surface a render event's component is drawn on, by name. Plugins draw
 * into surfaces; they do not provide them.
 *
 * The surfaces the plugin was compiled against (the keys of Elements):
 * `terminal` is Ink, drawing the hook's whole tree; `desktop`, `mobile` and
 * `vscode` (Claude Code Desktop, the mobile app, VS Code) ask over the wire.
 *
 * A name here is no promise that its host draws. Under a host that attaches
 * no surface, hooks, tools and commands run and nothing drawn shows:
 * `$.session.surfaces()` is empty there.
 *
 * @remarks A surface unknown at compile time may ask at run time under a
 *   name of its own; `e.surface` then holds a name outside this type.
 */
export type RenderSurface = keyof Elements & string;

/**
 * The members of `T` assignable to `S`; all of `T` when none is.
 */
export type Select<T, S> = [Extract<T, S>] extends [never] ? T : Extract<T, S>;

/**
 * One option of a `Select`: the value `onSelect` and `ui.select` carry, and
 * the text drawn for it (the value when absent).
 */
export type SelectOption = {
    value: string;
    label?: string;
};

/**
 * The props of `Select`, every surface's one-of-several picker: an address,
 * a label, the options, the one selected, the closure a pick runs. A leaf.
 *
 * Focused through the same ring as `Button` (`abovePrompt:focus`); keys reach
 * it only there (arrows move, Enter picks, Esc returns to the prompt), past
 * any `ui.key` hook; a pick raises `ui.select`, its bottom `onSelect`.
 */
export type SelectProps = {
    /**
     * The element's address: `e.element` at `ui.select`, what a matcher names.
     */
    key: string;
    /**
     * Text drawn before the current value.
     */
    label?: string;
    /**
     * What can be picked, in the order drawn; at least one, values unique.
     */
    options: readonly SelectOption[];
    /**
     * Which option is selected when drawn; the person's pick replaces it
     * until the hook draws another.
     */
    value?: string;
    /**
     * The site's focus ring starts here when the site takes the keyboard,
     * instead of on nothing, as the DOM's `autofocus`: Enter acts on it at once.
     *
     * A pane opened with `focus`, or the person's focus chord or click, is the
     * take. Of several in one site the first drawn wins; it raises `ui.focus`,
     * origin this plugin. A ring the person has moved stays where it was put.
     */
    autoFocus?: true;
    /**
     * Runs on a pick with the option's value, in the plugin's own environment:
     * the bottom of a `ui.select` chain. No model turn unless it asks one.
     */
    onSelect: (value: string, e: UiSelectArgument) => void;
};

/**
 * What the session has cost, as `/cost` and the status line total it; on an
 * agent (AgentInfo), its own requests' part of that.
 *
 * A client-side estimate, priced locally at list price or the managed
 * `modelPricing` rates, not authoritative billing data: it can run over or
 * under. Server-side billing (the invoice, or the cloud provider's bill) is
 * the final authority. On a subscription, usage inside the plan is not billed
 * in dollars, so there the figure is no charge at all.
 *
 * Do not bill anyone or make a financial decision from it. A mod that shows
 * it should label it an estimate.
 */
export type SessionCost = {
    /**
     * US dollars, summed over every priced API response this session, a mod's
     * `$.model` calls among them, and auto mode's classifier calls where the
     * account is billed for them; the engine's other side queries stay out.
     */
    usd: number;
    /**
     * Present once `usd` includes a model with no known price, which goes at
     * another model's rates: the note `/cost` prints.
     *
     * On an agent, only its own requests set it.
     */
    hasUnknownPrice?: true;
};

/**
 * The props of `Shader`, a scene `desktop` plays on the GPU: the shader file
 * `module` names, fed `values`, over one `Svg` child, shown alone on `mobile`.
 *
 * It draws in a `Backdrop` alone, one at most, at the root or in a `Box`.
 * Anywhere else, or over anything but one `Svg`, the tree is refused. The file
 * is TypeScript against 'claude-code/shader' (declared below), never GLSL. The
 * engine reads it at load and never runs it: it sends the app a checked form,
 * which the app feeds the time and the person's pointers itself. None of that
 * comes back to the mod, save a click on the bare backdrop (`ui.pointer`).
 *
 * The Svg shows alone on an app that plays no shaders, under Reduce Motion,
 * when the shader fails, flashes or runs too slowly, and when the engine
 * refuses the file or a prop. A hook cannot tell which the person got, so draw
 * the Svg as a finished scene. `claude plugin validate` lists the file with
 * its cost, or names the line it refuses.
 *
 * The Svg can be another mod's scene (`await next(e)`) where that is a bare
 * `Svg`. A hook may keep a Shader `next(e)` handed it and change its `values`,
 * not its `module`; otherwise the hook fails and is skipped.
 *
 * @example
 * // hooks/beam.ts holds `values({ x: [0, 1], y: [0, 1], clicks: [0, 9] })`
 * let aim = { x: 0.5, y: 0.5, clicks: 0 }
 * on("session.start", async ($, e, next) => {
 *   await $.theme.set({ backdrop: { scene: "stage" } })
 *   return next(e)
 * })
 * on("ui.render", { component: "Backdrop" }, ($, e, next) => {
 *   if (e.surface !== "desktop" && e.surface !== "mobile") return next(e)
 *   if (e.props.plugin !== "spotlight") return next(e)
 *   const { Shader, Svg } = $.ui.resolve(e)
 *   return (
 *     <Shader module="./beam.ts" values={aim}>
 *       <Svg source={STAGE_SVG} alt="An empty stage" />
 *     </Shader>
 *   )
 * })
 * on("ui.pointer", ($, e, next) => {
 *   aim = { x: e.x, y: 1 - e.y, clicks: aim.clicks + 1 }
 *   $.ui.invalidate("ui.render")
 *   return next(e)
 * })
 */
export type ShaderProps = {
    /**
     * The shader file's path, a string literal relative to this file, written
     * in the `Shader` element itself: `module="./beam.ts"`.
     *
     * Read off the source, as a `Client`'s is. A variable, a renamed `Shader`,
     * a path outside the plugin or no such file leaves the Svg; the mod loads.
     */
    module: string;
    /**
     * Finite numbers under the names the file's `values({ ... })` declares, 8 at
     * most, each held to its range; one left out is its low end. Another name is
     * refused.
     *
     * A redraw that changes only these keeps the shader running and eases it to
     * them. The app rounds each to 10 bits of its range, and clears the shader's
     * buffers once many have changed. So send state, never a stream on a timer:
     * what fades, moves or piles up belongs in a `buffer`, stepped with `dt`.
     */
    values?: {
        readonly [name: string]: number;
    };
};

/**
 * A Box's spacing: a number of character cells, the same on every surface,
 * or a step name that each surface sizes its own way. The terminal and VS
 * Code draw a step as cells: across, `xs` and `sm` 1, `md` 2, `lg` 3, `xl` 4;
 * down, `xs` and `sm` 0, `md` and `lg` 1, `xl` 2. Desktop and the phones each
 * use their own spacing scale, so there a step can be larger or smaller than
 * those cells. In a `mono` Box, a surface that draws one uses the cells.
 */
export type Space = number | 'xs' | 'sm' | 'md' | 'lg' | 'xl';

/**
 * The shape a `Box` and a `Text` share in a render tree: allowlisted props,
 * an optional `hover`, the group stamp a `hover.scope` earns, the mark of
 * the plugin whose drawing starts there, and children.
 *
 * `Tag` is which of the two; `Hover` is that element's hover props. Every
 * surface draws both: Ink's Box and Text on the terminal, a flex div and a
 * styled span on the desktop.
 */
export type StyledElement<Tag extends 'Box' | 'Text', Hover> = {
    type: Tag;
    /**
     * A Box's layout, position, spacing and border props and the `key` that
     * makes it a hover scope; a Text's colors and styles. Others are refused.
     */
    props?: Record<string, string | number | boolean>;
    /**
     * Style overrides the surface applies while the pointer is over the
     * nearest keyed Box, or over any member of the group `scope` names.
     *
     * Plain data, no hook. Nothing that moves a sibling: `borderStyle`
     * restyles a border the Box has, `display` only reveals a Box drawn
     * `"none"` (under a keyed Box or in a scope), an offset moves a placed Box.
     */
    hover?: Hover;
    /**
     * Whose group `hover.scope` names; absent without a `scope`.
     */
    group?: PluginStamp;
    /**
     * Whose part of the drawing starts here, set by the engine on each hook's
     * returned root. A hook's own mark is kept; another plugin's at most as
     * often as `next(e)` handed it, and it may move. It proves no author.
     */
    part?: PluginStamp;
    /**
     * In order: a Box holds elements and strings (core wraps each string in
     * a Text); a Text holds strings and inline elements, never an engine node.
     */
    children?: RenderNode[];
};

/**
 * The props of `Svg`, the remote surfaces' vector leaf: the markup is the
 * element's data, as a string is a Text's, drawn isolated.
 *
 * A leaf: no children. The surface never lets the markup reach the page
 * (the engine bounds it; the desktop draws it as an image, or in a sandboxed
 * frame when `isInteractive`; the editor as an image; the mobile app in a
 * web view).
 */
export type SvgProps = {
    /**
     * The SVG document, `<svg ...>...</svg>`, at most 131072 characters.
     */
    source: string;
    /**
     * What the drawing says, for a reader that cannot see it; required, since
     * a surface without the element draws nothing else of it.
     */
    alt: string;
    /**
     * CSS pixels; absent, the box takes the markup's own width up to the slot.
     */
    width?: number;
    /**
     * CSS pixels; absent, the markup's own height at the drawn width.
     */
    height?: number;
    /**
     * `true` draws the SVG in a script-less sandboxed frame so hover, CSS
     * `:hover`, SMIL animation and `<title>` tooltips work; absent, an image.
     * The editor ignores it and always draws an image, where SMIL and CSS
     * animation can run but hover, CSS `:hover` and `<title>` tooltips never
     * work.
     *
     * It never enables script or event-handler attributes (the frame has no
     * allow-scripts and the scrub strips them); presses that other plugins
     * should observe go on an enclosing element.
     */
    isInteractive?: boolean;
};

/**
 * The `Text` props a `hover` may override (its colors and styles, not its
 * wrapping) and `scope`, the hover group it joins; a `Button`'s label too.
 */
export type TextHoverProps = {
    /**
     * Names a hover group of this plugin's: every element it draws with the
     * same `scope`, in any site but a `Backdrop` or an `Underlay`, lights while
     * any is hovered.
     *
     * Another plugin's elements under the same string are a different group.
     * One to 64 characters, no control characters; no keyed Box needed. On the
     * terminal a Text nested in a Text follows its group but cannot heat it.
     */
    scope?: string;
    color?: Color;
    backgroundColor?: Color;
    dimColor?: boolean;
    bold?: boolean;
    italic?: boolean;
    underline?: boolean;
    strikethrough?: boolean;
    inverse?: boolean;
};

/**
 * The props of `Text`: colors, styles, and the size, weight, face and digits
 * each surface draws its own way. Colors are a theme key or a raw color.
 */
export type TextProps = {
    /**
     * Style overrides applied by the surface while the pointer is over the
     * nearest enclosing keyed `Box`, or, given a `scope`, over its group.
     *
     * No hook runs and nothing crosses to the plugin. Refused outside a keyed
     * Box unless it names a `scope`.
     */
    hover?: TextHoverProps;
    color?: Color;
    backgroundColor?: Color;
    /**
     * The run dimmed: on the terminal, drawn in the theme's dim color.
     *
     * Faint too where that color is the palette's own white or black, as
     * plain text is, unless the run is bold, inverse or on a background of
     * any other color.
     */
    dimColor?: boolean;
    /**
     * The text size, a step on a scale each surface maps to its own type sizes.
     *
     * Absent, the enclosing Text's, or `body`. The terminal has one size and
     * ignores it.
     */
    size?: 'caption' | 'footnote' | 'body' | 'heading' | 'title';
    /**
     * How heavy the text is, drawn at the nearest weight the surface has.
     *
     * Absent, the enclosing Text's. The terminal draws `semibold` and `bold`
     * as bold and cannot draw a lighter weight inside a bold Text.
     */
    weight?: 'regular' | 'medium' | 'semibold' | 'bold';
    /**
     * The surface's monospaced face at the same size. The terminal is always
     * monospaced and ignores it.
     */
    mono?: boolean;
    /**
     * Digits of one width, for a number that changes by itself on screen (a
     * timer, a percentage) or numbers stacked in a column to line up.
     *
     * The terminal's digits are already one cell each.
     */
    tabular?: boolean;
    /**
     * The older spelling of a semibold weight.
     *
     * @deprecated Use `weight`. `bold: true` is read as `weight: 'semibold'`,
     * and an explicit `weight` outranks it; a `hover`'s `bold` still applies.
     */
    bold?: boolean;
    italic?: boolean;
    underline?: boolean;
    strikethrough?: boolean;
    inverse?: boolean;
    /**
     * The direction the text reads in: `rtl` for a right-to-left script, so a
     * row of it that opens with a Latin word or a number reads right to left.
     *
     * Absent, each row reads by its first strong letter. Where the engine
     * orders the letters itself, `rtl` rows are also flush right; a terminal
     * that reorders text by itself draws the Text exactly as without `dir`.
     */
    dir?: 'ltr' | 'rtl';
    /**
     * What a line too wide for its Box does. `wrap`, the default, breaks it into
     * rows. The others keep it on one row with an ellipsis: `end`, `truncate` and
     * `truncate-end` at its end, `truncate-start` at its start, `middle` and
     * `truncate-middle` in its middle (Desktop and VS Code always cut the end).
     * `clip` leaves no ellipsis, though the terminal draws one. A phone wraps a
     * cut at the end all the same unless `maxLines` is set.
     */
    wrap?: 'wrap' | 'end' | 'middle' | 'truncate' | 'truncate-start' | 'truncate-middle' | 'truncate-end' | 'clip';
    /**
     * The most rows the Text draws, a whole number from 1: past them, its last
     * row ends in an ellipsis. With a `wrap` that cuts the start or middle, or
     * `clip`, each line stays on one row whatever the number. A phone lifts
     * `maxLines` and `clip` at accessibility text sizes, to show the rest.
     */
    maxLines?: number;
};

/**
 * The theme keys named for what a color means: text, status, the prompt box
 * and its modes, and diffs, as the custom theme reference lists them.
 *
 * A tree that names one follows the person's theme. Another key the theme
 * holds resolves too, typed as any string is (Color).
 */
export type ThemeKey = 'text' | 'inverseText' | 'inactive' | 'subtle' | 'suggestion' | 'remember' | 'success' | 'error' | 'warning' | 'merged' | 'claude' | 'permission' | 'planMode' | 'autoAccept' | 'promptBorder' | 'bashBorder' | 'ide' | 'diffAdded' | 'diffRemoved' | 'diffAddedDimmed' | 'diffRemovedDimmed' | 'diffAddedWord' | 'diffRemovedWord';

/**
 * Why a turn ended: the model answered, the user interrupted it, the model
 * refused with no fallback model to retry on, or an API error ended it.
 */
export type TurnCompleteReason = 'answer' | 'aborted' | 'refusal' | 'error';

/**
 * What a model turn, or one response inside it, cost as the API reported it:
 * the four token counts (ModelUsage), the cache writes by lifetime and the
 * model's id.
 *
 * A turn's counts are its responses' summed; its model is the last response's.
 */
export type TurnUsage = ModelUsage & {
    /**
     * The part of `cache_creation_input_tokens` written for five minutes.
     *
     * Present with `ephemeral_1h_input_tokens` or not at all: absent where no
     * write named its lifetime (none was made, or the provider reports none).
     * The two never sum past the whole; `/cost` prices the rest as five minutes.
     */
    ephemeral_5m_input_tokens?: number;
    /**
     * The part of `cache_creation_input_tokens` written for one hour; present
     * with `ephemeral_5m_input_tokens`.
     */
    ephemeral_1h_input_tokens?: number;
    /**
     * Which model answered, by the id the API reports.
     */
    model: string;
};

/**
 * The argument of `ui.input`: a change of, or a submit from, an `Input` a
 * render hook drew. Flat and frozen like every event's.
 *
 * A hook naming no `plugin` hears its own plugin's fields alone. Another
 * plugin addresses one field by matcher, `{ plugin: "*" }` for every one:
 * `on("ui.input", { plugin: "roster", element: "reply" }, ...)`.
 */
export type UiInputArgument = {
    /**
     * Whose `ui.render` hook drew the element.
     */
    plugin: string;
    /**
     * The `key` the hook gave its `Input`: its address, what a matcher names.
     */
    element: string;
    /**
     * The render component the element was drawn in (`AbovePrompt`,
     * `ToolUse`, ...).
     */
    component: RenderComponent;
    /**
     * The instance the element was drawn in: the `requestId` the `ui.render`
     * hook that drew it saw (a tool row's tool_use_id, a pane's id).
     */
    requestId: string;
    /**
     * Where the typing came from, one literal per member, so
     * `if (e.surface === "terminal")` narrows `e`.
     */
    surface: RenderSurface;
    /**
     * `change` after every edit of the text; `submit` on Enter.
     */
    kind: 'change' | 'submit';
    /**
     * The field's whole text at that moment; a hook above may rewrite it for
     * the plugins beneath and the element's own handler.
     *
     * A field of several lines joins them with `\n`; a submit trims nothing.
     */
    value: string;
};

/**
 * The argument of `ui.press`: a press on a `Button` a render hook drew, or
 * on an answered `Markdown` link. Flat and frozen like every event's.
 *
 * A hook naming no `plugin` hears its own plugin's presses alone. Another
 * plugin addresses one button by matcher, `{ plugin: "*" }` for every one:
 * `on("ui.press", { plugin: "explainer", element: "explain" }, ...)`.
 */
export type UiPressArgument = {
    /**
     * Whose `ui.render` hook drew the element.
     */
    plugin: string;
    /**
     * The `key` the hook gave its `Button` or `Markdown`: its address, what a
     * matcher names.
     */
    element: string;
    /**
     * The render component the element was drawn in (`ToolUse`,
     * `AssistantMessage`, ...).
     */
    component: RenderComponent;
    /**
     * The instance the element was drawn in: the `requestId` the `ui.render`
     * hook that drew it saw (a tool row's tool_use_id, a pane's id).
     */
    requestId: string;
    /**
     * Where the press came from, one literal per member, so
     * `if (e.surface === "terminal")` narrows `e`.
     */
    surface: RenderSurface;
    /**
     * Where the press landed, when the element is a `Markdown` whose links
     * its plugin answers (`onLinkPress`); absent for a `Button`.
     *
     * A hook may rewrite its `href` for the hooks and the closure beneath; one
     * that adds or drops it fails, and the press goes on beneath it.
     */
    link?: PressedLink;
};

/**
 * The argument of `ui.select`: a pick from a `Select` a render hook drew.
 * Flat and frozen like every event's.
 *
 * A hook naming no `plugin` hears its own plugin's pickers alone. Another
 * plugin addresses one picker by matcher, `{ plugin: "*" }` for every one:
 * `on("ui.select", { plugin: "roster", element: "peer" }, ...)`.
 */
export type UiSelectArgument = {
    /**
     * Whose `ui.render` hook drew the element.
     */
    plugin: string;
    /**
     * The `key` the hook gave its `Select`: its address, what a matcher names.
     */
    element: string;
    /**
     * The render component the element was drawn in (`AbovePrompt`,
     * `ToolUse`, ...).
     */
    component: RenderComponent;
    /**
     * The instance the element was drawn in: the `requestId` the `ui.render`
     * hook that drew it saw (a tool row's tool_use_id, a pane's id).
     */
    requestId: string;
    /**
     * Where the pick came from, one literal per member, so
     * `if (e.surface === "terminal")` narrows `e`.
     */
    surface: RenderSurface;
    /**
     * The picked option's value; a hook above may rewrite it for the plugins
     * beneath and the element's own handler.
     */
    value: string;
};
