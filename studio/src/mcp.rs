//! MCP over HTTP (stateless, JSON replies): the same build the web page shows.
use crate::App;
use serde_json::{Value, json};

const HELP: &str = "The player's build, shown live on the studio web page: what you change here moves on their screen at once, and what they click there is in the next studio_state. Every number is computed by Path of Building. Plan first, apply when the player agreed; studio_undo takes a change back.";

fn tools() -> Value {
    let ids = json!({"type": "array", "items": {"type": "integer"}});
    let attribute = json!({"enum": ["str", "dex", "int"], "description": "For attribute nodes on the way (default str)"});
    let tool = |name: &str, read_only: bool, description: &str, properties: Value, required: Value| {
        json!({"name": name, "description": description,
            "inputSchema": {"type": "object", "properties": properties, "required": required, "additionalProperties": false},
            "annotations": {"readOnlyHint": read_only, "destructiveHint": false, "openWorldHint": false}})
    };
    json!([
        tool("studio_state", true, "The build now on the page: class, level, points, stats, taken passives, skills.", json!({}), json!([])),
        tool("studio_load", false, "Opens a build from a Path of Building code or XML.", json!({"code": {"type": "string"}, "xml": {"type": "string"}, "name": {"type": "string"}}), json!([])),
        tool("studio_new", false, "Opens an empty build.", json!({"class": {"type": "string"}, "ascendancy": {"type": "string"}, "level": {"type": "integer"}}), json!(["class"])),
        tool("studio_find", true, "Finds passives by name or stat text, nearest first. points = cost to reach.", json!({"query": {"type": "string"}}), json!(["query"])),
        tool("studio_try", true, "Computes adding and removing passives without changing the build. Nodes on the way are added too.", json!({"add": ids, "remove": ids, "attribute": attribute}), json!([])),
        tool("studio_change", false, "Takes and removes passives; the page shows it at once. Nodes on the way are added, nodes cut off are removed.", json!({"add": ids, "remove": ids, "attribute": attribute}), json!([])),
        tool("studio_plan", false, "Looks for the best passives for a goal and shows the plan on the page; the build stays as it is. Keeps EHP, Life + ES, resistances, Spirit and attribute requirements ('worse' lists what it could not keep). Greedy: good, not proven best.", json!({"goal": {"enum": ["dps", "ehp", "balanced"]}, "points": {"type": "integer", "description": "New points to spend"}, "respec": {"type": "integer", "description": "Taken points it may move, up to 40"}, "attribute": attribute}), json!(["goal"])),
        tool("studio_apply_plan", false, "Applies the plan now shown on the page.", json!({}), json!([])),
        tool("studio_main_skill", false, "Chooses the skill group whose damage is computed (1-based, order of studio_state skills).", json!({"group": {"type": "integer"}}), json!(["group"])),
        tool("studio_undo", false, "Takes back the last change.", json!({}), json!([])),
        tool("studio_export", true, "The Path of Building code of the build.", json!({}), json!([])),
    ])
}

/// Answers one JSON-RPC message; None for notifications.
pub async fn handle(app: &App, msg: Value) -> Option<Value> {
    let id = msg.get("id")?.clone();
    let params = &msg["params"];
    let result = match msg["method"].as_str().unwrap_or("") {
        "initialize" => json!({
            "protocolVersion": params["protocolVersion"].as_str().unwrap_or("2025-06-18"),
            "capabilities": {"tools": {}},
            "serverInfo": {"name": "studio", "version": env!("CARGO_PKG_VERSION")},
            "instructions": HELP,
        }),
        "ping" => json!({}),
        "tools/list" => json!({"tools": tools()}),
        "tools/call" => {
            let name = params["name"].as_str().unwrap_or("");
            let known = tools().as_array().is_some_and(|t| t.iter().any(|t| t["name"] == name));
            let out = match name.strip_prefix("studio_") {
                Some(f) if known => app.call(f, params["arguments"].clone()).await,
                _ => Err(format!("Unknown tool {name}")),
            };
            let (text, failed) = match out {
                Ok(mut v) => {
                    if name == "studio_export" {
                        v = json!({"code": v["code"]});
                    }
                    (v.to_string(), false)
                }
                Err(e) => (e, true),
            };
            json!({"content": [{"type": "text", "text": text}], "isError": failed})
        }
        other => return Some(json!({"jsonrpc": "2.0", "id": id, "error": {"code": -32601, "message": format!("Unknown method {other}")}})),
    };
    Some(json!({"jsonrpc": "2.0", "id": id, "result": result}))
}
