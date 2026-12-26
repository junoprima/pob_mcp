//! MCP over HTTP (stateless, JSON replies): the same build the web page shows.
use crate::App;
use serde_json::{Value, json};
use std::sync::Arc;
use std::time::Instant;

const VERSIONS: [&str; 3] = ["2025-11-25", "2025-06-18", "2025-03-26"];

const HELP: &str = "The player's build, shown live on the studio web page: what you change here moves on their screen at once, and what they click there is in the next studio_state. Every number is computed by Path of Building. Plan first, apply when the player agreed; studio_undo takes a change back.";

fn tools() -> Value {
    let ids = json!({"type": "array", "items": {"type": "integer"}});
    let texts = json!({"type": "array", "items": {"type": "string"}});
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
        tool("studio_plan", false, "Looks for the best passives for a goal and shows the plan on the page; the build stays as it is. Keeps EHP, Life + ES, resistances, Spirit and attribute requirements ('worse' lists what it could not keep). A search: good, not proven best.", json!({"goal": {"enum": ["dps", "ehp", "balanced"]}, "points": {"type": "integer", "description": "New points to spend"}, "respec": {"type": "integer", "description": "Taken points it may move, up to 40"}, "seconds": {"type": "integer", "description": "Search time, default 10, up to 60: longer finds more"}, "attribute": attribute}), json!(["goal"])),
        tool("studio_apply_plan", false, "Applies the plan now shown on the page.", json!({}), json!([])),
        tool("studio_main_skill", false, "Chooses the skill group whose damage is computed (1-based, order of studio_state skills).", json!({"group": {"type": "integer"}}), json!(["group"])),
        tool("studio_suggest_gems", true, "Every support that fits a skill group, ranked by that skill's DPS in PoB, and what each support now in it is worth. Read the text: PoB counts effects that may need a kill, Rage or an enemy state.", json!({"group": {"type": "integer"}, "replace": {"type": "integer", "description": "Index of the support to replace; without it, one is added"}}), json!([])),
        tool("studio_gem", false, "One change to a skill group: add a support by name (with index: in place of that gem), remove the gem at index (the only skill gem of a group takes the group with it), or set its level, quality or enabled. Without group: add is a new skill.", json!({"group": {"type": "integer"}, "index": {"type": "integer"}, "add": {"type": "string"}, "remove": {"type": "boolean"}, "level": {"type": "integer"}, "quality": {"type": "integer"}, "enabled": {"type": "boolean"}, "weapon_set": {"type": "integer", "description": "The weapon set this group is used with: 1, 2, 3, or 0 for all"}, "main": {"type": "boolean", "description": "Make the new skill the main one"}}), json!([])),
        tool("studio_try_item", true, "Computes an item in every slot it fits: text copied in game, or the name of a unique.", json!({"text": {"type": "string"}, "unique": {"type": "string"}, "slot": {"type": "string"}}), json!([])),
        tool("studio_equip_item", false, "Equips an item from its text, or a unique by name (middle rolls); without slot, in an empty ring, charm, flask or jewel slot if there is one, else the first that fits. 'equipped' is the slot used.", json!({"text": {"type": "string"}, "unique": {"type": "string"}, "slot": {"type": "string"}}), json!([])),
        tool("studio_remove_item", false, "Takes the item out of a slot.", json!({"slot": {"type": "string"}}), json!(["slot"])),
        tool("studio_uniques", true, "Unique items that fit a slot, ranked by what each does to this build in PoB. A row with 'worse' breaks a defence or requirement. level = level needed.", json!({"slot": {"type": "string"}, "query": {"type": "string", "description": "Name or stat text"}, "goal": {"enum": ["dps", "ehp"]}}), json!(["slot"])),
        tool("studio_item_set", false, "Sets of gear in one build, to compare them: open one (id), copy the open one into a new set (copy), rename (name, with id), or delete one (remove).", json!({"id": {"type": "integer"}, "copy": {"type": "boolean"}, "name": {"type": "string"}, "remove": {"type": "integer"}}), json!([])),
        tool("studio_weapon_set", false, "Holds weapon set 1 or 2 (3 with a passive that grants it). A skill its weapons cannot use stays on the other set: see skill_weapon_set.", json!({"set": {"type": "integer"}}), json!(["set"])),
        tool("studio_edit_item", true, "Makes or changes an item without touching the build, and computes it in 'slot'. Start from the item in slot, or text, unique, or base (new item). Each list replaces the whole list. Returns 'text': pass it back to change more, and to studio_equip_item to put it on. Mods an item was made with here are chosen by id (studio_item_options); a copied item's mods line by line.", json!({"slot": {"type": "string"}, "text": {"type": "string"}, "unique": {"type": "string"}, "base": {"type": "string"}, "rarity": {"enum": ["NORMAL", "MAGIC", "RARE"]}, "title": {"type": "string"}, "quality": {"type": "integer"}, "mods": texts, "rolls": {"type": "array", "items": {"type": "integer"}, "description": "0 to 100 for each of mods, or for each roll of a unique"}, "sockets": {"type": "integer"}, "runes": texts, "corrupted": {"type": "boolean"}, "corruptions": texts, "keep_lines": ids, "add_mods": texts}), json!([])),
        tool("studio_item_options", true, "What can go in one place of an item (prefix, suffix, rune, corruption, or mod for a copied item), ranked by what it does to this build. Whether an item with these mods can be found or afforded is not known.", json!({"slot": {"type": "string"}, "kind": {"enum": ["prefix", "suffix", "mod", "rune", "corruption"]}, "index": {"type": "integer", "description": "Which prefix, suffix, socket or corruption, from 1"}, "text": {"type": "string", "description": "The draft; without it, the item in slot"}, "goal": {"enum": ["dps", "ehp"]}}), json!(["slot", "kind"])),
        tool("studio_level", false, "Sets the character's level.", json!({"level": {"type": "integer"}}), json!(["level"])),
        tool("studio_save", false, "Saves the build in builds/ under a new name; never overwrites.", json!({"name": {"type": "string"}}), json!(["name"])),
        tool("studio_try_convert_tree", true, "For a build on an old passive tree (studio_state tree is not latest_tree): what converting it to the newest tree would keep, lose and change, and the numbers before and after. The build stays as it is.", json!({}), json!([])),
        tool("studio_convert_tree", false, "Converts the build's passive tree to the newest one. Passives that are gone or cut off are lost and their points come free. The old tree stays in the build's tree list; studio_undo takes it back.", json!({}), json!([])),
        tool("studio_undo", false, "Takes back the last change.", json!({}), json!([])),
        tool("studio_export", true, "The Path of Building code of the build.", json!({}), json!([])),
    ])
}

/// Tools that leave the build as it is; a plan only waits on the page.
fn reads(name: &str) -> bool {
    name == "studio_plan" || name == "studio_save" || tools().as_array().is_some_and(|t| t.iter().any(|t| t["name"] == name && t["annotations"]["readOnlyHint"] == true))
}

/// Arguments against the tool's own schema: PoB's Lua would take a wrong type half-way into a change.
pub fn check(name: &str, args: &Value) -> Result<(), String> {
    let all = tools();
    let Some(tool) = all.as_array().into_iter().flatten().find(|t| t["name"].as_str().and_then(|n| n.strip_prefix("studio_")) == Some(name)) else {
        return Ok(()); // only the page uses it
    };
    let (args, schema) = (args.as_object().ok_or("Arguments are a JSON object")?, &tool["inputSchema"]);
    if let Some(missing) = schema["required"].as_array().into_iter().flatten().filter_map(Value::as_str).find(|k| !args.contains_key(*k)) {
        return Err(format!("{missing} is missing"));
    }
    for (key, v) in args {
        let want = &schema["properties"][key];
        let fits = match want["type"].as_str() {
            Some("string") => v.is_string(),
            Some("boolean") => v.is_boolean(),
            Some("integer") => v.is_i64(),
            Some("array") => v.as_array().is_some_and(|a| a.iter().all(|x| if want["items"]["type"] == "string" { x.is_string() } else { x.is_i64() })),
            _ if want["enum"].is_array() => want["enum"].as_array().is_some_and(|e| e.contains(v)),
            _ => return Err(format!("There is no argument {key}")),
        };
        if !fits {
            let kind = match want["type"].as_str() {
                Some("array") => format!("a list of {}", if want["items"]["type"] == "string" { "texts" } else { "whole numbers" }),
                Some("integer") => "a whole number".into(),
                Some(t) => format!("a {t}"),
                None => format!("one of {}", want["enum"]),
            };
            return Err(format!("{key} must be {kind}"));
        }
    }
    Ok(())
}

/// Answers one JSON-RPC message; None for notifications.
/// `client` is the name the program gave when it connected.
pub async fn handle(app: &Arc<App>, msg: Value, client: &str) -> Option<Value> {
    let id = msg.get("id")?.clone();
    let params = &msg["params"];
    let result = match msg["method"].as_str().unwrap_or("") {
        "initialize" => {
            app.agents.connected(client);
            json!({
            "protocolVersion": VERSIONS.iter().find(|v| params["protocolVersion"] == **v).unwrap_or(&VERSIONS[0]),
            "capabilities": {"tools": {}},
            "serverInfo": {"name": "studio", "version": env!("CARGO_PKG_VERSION")},
            "instructions": HELP,
            })
        }
        "ping" => json!({}),
        "tools/list" => json!({"tools": tools()}),
        "tools/call" => {
            let name = params["name"].as_str().unwrap_or("");
            let known = tools().as_array().is_some_and(|t| t.iter().any(|t| t["name"] == name));
            let started = Instant::now();
            let out = match name.strip_prefix("studio_") {
                Some(_) if known && !app.agents.may(reads(name)) => Err("The player has turned off changes by agents on the studio page (เชื่อมต่อ AI). Reading and planning still work.".into()),
                Some(f) if known => app.call(f, params["arguments"].clone()).await,
                _ => Err(format!("Unknown tool {name}")),
            };
            app.agents.note(client, name, started.elapsed(), out.as_ref().err());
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

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn arguments_are_checked_before_the_engine_sees_them() {
        assert!(check("change", &json!({"add": [1, 2], "attribute": "dex"})).is_ok());
        assert!(check("state", &json!({})).is_ok() && check("open_saved", &json!({"name": "x"})).is_ok());
        for (name, bad) in [("change", json!({"add": 5})), ("change", json!({"add": ["a"]})), ("change", json!({"attribute": "luck"})), ("level", json!({})), ("level", json!({"level": 1.5})), ("state", json!({"x": 1})), ("state", json!([]))] {
            assert!(check(name, &bad).is_err(), "{name} {bad}");
        }
    }
}
