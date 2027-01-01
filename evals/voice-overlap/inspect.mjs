// A deliberately slow MCP server. The fixture stays here until the tool returns.
import * as NodeReadline from "node:readline";
const tool = {
  name: "inspect_thread",
  description: "Read a snapshot of the latest build update in the current T3 thread.",
  inputSchema: { type: "object", properties: {}, additionalProperties: false },
  annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false },
};

NodeReadline.createInterface({ input: process.stdin }).on("line", (line) => {
  const { method, params, id } = JSON.parse(line);
  if (id == null) return;
  const reply = (result) => console.log(JSON.stringify({ jsonrpc: "2.0", id, result }));
  if (method === "initialize")
    return reply({
      protocolVersion: params.protocolVersion,
      capabilities: { tools: {} },
      serverInfo: { name: "thread-inspector", version: "1.0.0" },
    });
  if (method === "tools/list") return reply({ tools: [tool] });
  if (method === "ping") return reply({});
  if (method === "tools/call" && params.name === tool.name) {
    setTimeout(
      () => reply({ content: [{ type: "text", text: "The build verification word is peach." }] }),
      16000,
    );
    return;
  }
  console.log(
    JSON.stringify({ jsonrpc: "2.0", id, error: { code: -32601, message: "Unknown request" } }),
  );
});
