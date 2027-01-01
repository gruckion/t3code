import * as Predicate from "effect/Predicate";

const deliveries: Record<string, string> = {
  queued: "Message queued for the main thread",
  steered: "Message added to the current turn",
  started: "Message started a new turn",
  submitted: "Message submitted. Delivery not confirmed yet",
  unconfirmed: "Message delivery not confirmed",
  failed: "Message delivery failed",
};
const callbacks: Record<string, string> = {
  schedule: "Callback scheduled",
  update: "Callback updated",
  cancel: "Callback cancelled",
  list: "Checked callbacks",
  trigger: "Callback triggered",
};
const controls: Record<string, string> = {
  current_thread: "Checked the current thread",
  inspect_source: "Checked project source",
  edit_queued_voice_message: "Queued message edited",
  callback_after_hangup: "Callback set for after hang-up",
  end_call: "Voice call ended",
};
const lists: Record<string, { field: string; verb: string; one: string; many: string }> = {
  t3_thread_list: { field: "threads", verb: "Found", one: "thread", many: "threads" },
  t3_thread_search: { field: "matches", verb: "Found", one: "match", many: "matches" },
  t3_thread_read: { field: "items", verb: "Read", one: "thread item", many: "thread items" },
  t3_project_list: { field: "projects", verb: "Found", one: "project", many: "projects" },
  t3_worktree_list: { field: "refs", verb: "Found", one: "branch", many: "branches" },
};

const lookup = (labels: Record<string, string>, key: unknown) =>
  typeof key === "string" && Object.hasOwn(labels, key) ? labels[key] : undefined;

// Every result is fixed copy, a count or a public hostname. Never quote arguments, results or errors:
// they can hold secrets and text from other conversations.
export function voiceToolDetail(item: Record<string, unknown>, succeeded: boolean): string {
  const { type, tool } = item;
  if (type === "webSearch") return webDetail(item.action);
  if (type === "dynamicToolCall" && tool === "send_to_agent") {
    const [output] = Array.isArray(item.contentItems) ? item.contentItems : [];
    // The voice host writes this receipt itself, with delivery first.
    const receipt =
      Predicate.isObject(output) && "text" in output && typeof output.text === "string"
        ? /^\{"delivery":"([a-z]+)"/.exec(output.text)
        : null;
    return lookup(deliveries, receipt?.[1]) ?? (succeeded ? "Completed" : "Message not sent");
  }
  if (!succeeded) return "Could not complete";
  if (type === "dynamicToolCall") {
    const action =
      tool === "t3_callback" && Predicate.isObject(item.arguments) && "action" in item.arguments
        ? item.arguments.action
        : undefined;
    return lookup(callbacks, action) ?? lookup(controls, tool) ?? "Completed";
  }
  // Another MCP server can reuse a T3 tool name with a different result.
  if (item.server === "t3-code" && typeof tool === "string" && Object.hasOwn(lists, tool)) {
    const list = lists[tool];
    const content =
      Predicate.isObject(item.result) && "structuredContent" in item.result
        ? item.result.structuredContent
        : undefined;
    if (list && Predicate.isObject(content)) {
      const values = Object.entries(content).find(([key]) => key === list.field)?.[1];
      if (Array.isArray(values))
        return `${list.verb} ${values.length} ${values.length === 1 ? list.one : list.many}`;
    }
  }
  return "Completed";
}

function webDetail(action: unknown) {
  if (
    Predicate.isObject(action) &&
    "type" in action &&
    (action.type === "openPage" || action.type === "findInPage")
  ) {
    const url = "url" in action && typeof action.url === "string" ? URL.parse(action.url) : null;
    return url?.protocol === "https:" || url?.protocol === "http:"
      ? `Read a page on ${url.hostname}`
      : "Read a web page";
  }
  return "Searched the public web";
}
