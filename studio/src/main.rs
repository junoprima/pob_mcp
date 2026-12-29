mod agents;
mod art;
mod engine;
mod mcp;
mod pictures;
mod store;
mod tabs;
mod words;

use axum::body::Bytes;
use axum::extract::{Path as UrlPath, Query, Request, State};
use axum::http::{HeaderMap, StatusCode, header};
use axum::middleware::{self, Next};
use axum::response::{Html, IntoResponse, Response};
use axum::routing::{get, post};
use axum::{Json, Router};
use engine::Engine;
use serde_json::{Value, json};
use std::collections::HashMap;
use std::io::IsTerminal;
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::time::Duration;
use std::sync::atomic::Ordering;
use tabs::Tab;

/// What the page shows: the build and the plan waiting on top of it.
#[derive(Clone, Default)]
struct View {
    rev: u64,
    state: Value,
    plan: Value,
}

struct App {
    tabs: tabs::Tabs,
    /// Path of Building, and what lets it run without its window.
    pob: PathBuf,
    shim: PathBuf,
    trees: PathBuf,
    store: store::Store,
    agents: agents::Agents,
    pictures: pictures::Pictures,
}

impl App {
    /// Runs to its end even when the caller hangs up: a half-followed change would leave the page behind the engine.
    async fn call(self: &Arc<Self>, tab: &Arc<Tab>, name: &str, args: Value) -> Result<Value, String> {
        let args = if args.is_null() { json!({}) } else { args };
        mcp::check(name, &args)?;
        let (app, tab, name) = (self.clone(), tab.clone(), name.to_owned());
        tokio::spawn(async move { app.run(&tab, &name, args).await }).await.map_err(|_| "studio failed inside: restart it".to_string())?
    }

    fn tab_list(&self) -> Value {
        self.tabs.list(&self.agents.live())
    }

    /// Starts the engine of a tab that sleeps and opens the build kept for it. The caller has the tab's turn.
    async fn wake<'a>(&self, tab: &'a Tab) -> Result<&'a Engine, String> {
        if let Some(engine) = tab.engine.get() {
            return Ok(engine);
        }
        let (pob, shim) = (self.pob.clone(), self.shim.clone());
        let engine = tokio::task::spawn_blocking(move || Engine::start(&pob, &shim)).await.map_err(|e| e.to_string())??;
        let last = self.store.session(tab.id);
        let mut state = Err(String::new());
        if !last.is_null() {
            state = engine.call("load", last).await;
        }
        if state.is_err() {
            self.store.set_session_aside(tab.id);
            state = engine.call("new", json!({"class": "Ranger"})).await;
        }
        let state = state?;
        let _ = tab.engine.set(engine);
        tab.view.send_modify(|v| *v = View { rev: v.rev + 1, state, plan: Value::Null });
        self.tabs.pulse.send_modify(|p| *p += 1);
        tab.engine.get().ok_or("the engine did not start".into())
    }

    async fn run(&self, tab: &Tab, name: &str, args: Value) -> Result<Value, String> {
        // Also answered while a plan is being searched
        match name {
            "agents" => return Ok(self.agents.view(|chat| self.tabs.of_chat(chat))),
            "tabs" => return Ok(json!({"tabs": self.tab_list()})),
            "move_chat" => {
                self.tabs.move_chat(args["session"].as_str().unwrap_or(""), args["tab"].as_u64().unwrap_or(0))?;
                return Ok(json!({}));
            }
            "open_tab" => {
                let new = self.tabs.open()?;
                let filled = if args["closed"] == true {
                    self.store.reopen(new.id)
                } else {
                    if args["copy"] == true {
                        self.store.keep_session(new.id, &self.store.session(tab.id));
                    }
                    Ok(())
                };
                if let Err(e) = filled {
                    self.tabs.close(new.id, || Ok(()))?;
                    return Err(e);
                }
                return Ok(json!({"id": new.id}));
            }
            "close_tab" => {
                let id = args["id"].as_u64().ok_or("id is missing")?;
                let old = self.tabs.get(Some(id)).ok_or(format!("There is no tab {id}"))?;
                // What is being computed there ends first, so the build kept is the last one
                let _turn = old.turn.lock().await;
                self.tabs.close(id, || self.store.close_tab(id))?;
                return Ok(json!({}));
            }
            "allow_agents" => {
                self.agents.allow(args["edits"].as_bool().ok_or("edits is true or false")?)?;
                return Ok(self.agents.view(|chat| self.tabs.of_chat(chat)));
            }
            _ => {}
        }
        let _turn = tab.turn.lock().await;
        if self.tabs.get(Some(tab.id)).is_none() {
            return Err("This tab was closed".into());
        }
        let engine = self.wake(tab).await?;
        match name {
            "state" | "find" | "try" | "export" | "tree" | "suggest_gems" | "gem_names" | "try_item" | "affinity" | "time_lost" | "timeless" | "try_timeless" | "spectrum" | "uniques" | "item_tip" | "edit_item" | "item_options" | "item_bases" | "try_convert_tree" | "numbers" | "summary" | "compare" | "try_gem" | "gem_upgrades" => engine.call(name, args).await,
            "config" | "quests" if args.get("set").is_none() => engine.call(name, args).await,
            "plan" => {
                let plan = engine.call(name, args).await?;
                tab.view.send_modify(|v| {
                    v.rev += 1;
                    v.plan = plan.clone();
                });
                Ok(plan)
            }
            // Where each build comes from is told by one key; one that cannot be read says so in its row
            "line_up" => {
                let asked = args["builds"].as_array().filter(|b| (1..=8).contains(&b.len())).ok_or("builds is a list of 1 to 8 builds")?;
                let builds = asked.iter().map(|b| self.source(b)).collect::<Result<Vec<_>, _>>()?;
                engine.call(name, json!({"builds": builds, "config": args["config"]})).await
            }
            "clear_plan" => {
                tab.view.send_modify(|v| {
                    v.rev += 1;
                    v.plan = Value::Null;
                });
                Ok(json!({}))
            }
            "apply_plan" => {
                let plan = tab.view.borrow().plan.clone();
                if plan.is_null() {
                    return Err("There is no plan: call studio_plan first".into());
                }
                self.change(tab, "change", json!({"add": plan["add"], "remove": plan["remove"], "attribute": plan["attribute"], "weapon_set": plan["weapon_set"]})).await
            }
            "load" | "new" | "change" | "main_skill" | "undo" | "gem" | "equip_item" | "equip_timeless" | "equip_spectrum" | "remove_item" | "move_jewels" | "item_set" | "weapon_set" | "level" | "convert_tree" | "attribute" | "config" | "quests" => self.change(tab, name, args).await,
            "builds" => Ok(self.store.list()),
            "build_cards" => Ok(self.store.cards()),
            // For the page only: agents have no tool for these
            "remove_build" => Ok(json!({"removed": self.store.remove(args["name"].as_str().unwrap_or(""))?})),
            "restore_build" => Ok(json!({"name": self.store.restore(args["removed"].as_str().unwrap_or(""))?})),
            "rename_build" => {
                let (old, new) = (args["name"].as_str().unwrap_or(""), self.store.rename(args["name"].as_str().unwrap_or(""), args["to"].as_str().unwrap_or(""))?);
                if tab.view.borrow().state["name"] == old {
                    self.change(tab, "rename", json!({"name": new})).await?;
                }
                Ok(json!({"name": new}))
            }
            "pob_builds" => Ok(self.store.their_cards()),
            "open_pob_build" => {
                let name = args["name"].as_str().unwrap_or("");
                let xml = self.store.read_theirs(name)?;
                self.change(tab, "load", json!({"xml": xml, "name": name.rsplit('/').next()})).await
            }
            "reports" => Ok(self.store.reports()),
            "open_saved" => {
                let name = args["name"].as_str().unwrap_or("");
                let xml = self.store.read(name)?;
                self.change(tab, "load", json!({"xml": xml, "name": name})).await
            }
            "copy_flasks" => {
                let mut from = args;
                if let Some(name) = from["name"].as_str() {
                    from = json!({"xml": self.store.read(name)?});
                }
                self.change(tab, name, from).await
            }
            "save" => {
                let xml = engine.call("export", Value::Null).await?;
                let name = self.store.save(args["name"].as_str().unwrap_or("build"), xml["xml"].as_str().unwrap_or(""))?;
                // The page goes by the new name; a plan shown there stays
                let state = engine.call("rename", json!({"name": name})).await?;
                self.store.keep_session(tab.id, &json!({"name": name, "xml": xml["xml"]}));
                tab.view.send_modify(|v| {
                    v.rev += 1;
                    v.state = state;
                });
                Ok(json!({"saved": name}))
            }
            _ => Err(format!("Unknown function {name}")),
        }
    }

    fn source(&self, b: &Value) -> Result<Value, String> {
        let text = |k: &str| b[k].as_str();
        let (name, xml) = if let Some(name) = text("saved") {
            (name.to_owned(), self.store.read(name))
        } else if let Some(name) = text("pob") {
            (name.rsplit('/').next().unwrap_or(name).to_owned(), self.store.read_theirs(name))
        } else if let Some(id) = b["tab"].as_u64() {
            let kept = if self.tabs.get(Some(id)).is_some() { self.store.session(id) } else { Value::Null };
            (kept["name"].as_str().map_or(format!("Tab {id}"), str::to_owned), kept["xml"].as_str().map(str::to_owned).ok_or(format!("There is no build in tab {id}")))
        } else if text("code").is_some() || text("xml").is_some() {
            return Ok(b.clone());
        } else {
            return Err("Each build is one of saved, pob, tab, code or xml".into());
        };
        Ok(match xml {
            Ok(xml) => json!({"name": name, "xml": xml}),
            Err(error) => json!({"name": name, "error": error}),
        })
    }

    async fn change(&self, tab: &Tab, name: &str, args: Value) -> Result<Value, String> {
        let engine = self.wake(tab).await?;
        let state = engine.call(name, args).await?;
        tab.view.send_modify(|v| *v = View { rev: v.rev + 1, state: state.clone(), plan: Value::Null });
        // Kept for the next start; a full disk must not undo the change just made
        self.tabs.pulse.send_modify(|p| *p += 1);
        match engine.call("export", Value::Null).await {
            Ok(build) => self.store.keep_session(tab.id, &json!({"name": state["name"], "xml": build["xml"]})),
            Err(e) => eprintln!("session not kept: {e}"),
        }
        Ok(state)
    }
}

type Shared = State<Arc<App>>;

/// Only this computer's own pages and programs: a web site must not drive the engine through the browser.
async fn local_only(req: Request, next: Next) -> Response {
    if is_local(req.headers()) { next.run(req).await } else { StatusCode::FORBIDDEN.into_response() }
}

fn is_local(headers: &HeaderMap) -> bool {
    let get = |k| headers.get(k).map(|v| v.to_str().unwrap_or("?"));
    let host = get(header::HOST);
    host.is_some_and(|h| matches!(h.rsplit_once(':').map_or(h, |(name, _)| name), "127.0.0.1" | "localhost"))
        && get(header::ORIGIN).is_none_or(|o| o.strip_prefix("http://") == host)
}

/// `?tab=` names the tab; without it, the first one.
fn tab_of(app: &App, q: &HashMap<String, String>) -> Option<Arc<Tab>> {
    match q.get("tab") {
        Some(id) => app.tabs.get(Some(id.parse().ok()?)),
        None => app.tabs.get(None),
    }
}

async fn api(State(app): Shared, UrlPath(name): UrlPath<String>, Query(q): Query<HashMap<String, String>>, Json(args): Json<Value>) -> Response {
    let done = match tab_of(&app, &q) {
        Some(tab) => app.call(&tab, &name, args).await,
        None => Err("This tab was closed".into()),
    };
    match done {
        Ok(v) => Json(v).into_response(),
        Err(e) => (StatusCode::BAD_REQUEST, Json(json!({"error": e}))).into_response(),
    }
}

/// Answers when the tab has something newer than `since`, the list of tabs something newer than `pulse`, or after 25 seconds.
async fn view(State(app): Shared, Query(q): Query<HashMap<String, String>>) -> Json<Value> {
    let number = |k| q.get(k).and_then(|s: &String| s.parse::<u64>().ok());
    let (since, seen) = (number("since"), number("pulse"));
    let tabs = |mut out: Value| {
        out["pulse"] = json!(*app.tabs.pulse.borrow());
        out["tabs"] = app.tab_list();
        out["closed"] = json!(app.store.closed_name());
        Json(out)
    };
    let Some(tab) = tab_of(&app, &q) else { return tabs(json!({"gone": true})) };
    if since.is_none() {
        app.tabs.shown.store(tab.id, Ordering::Relaxed);
        if !tab.engine.initialized() && let Err(e) = app.call(&tab, "state", Value::Null).await {
            return tabs(json!({"error": e}));
        }
    }
    let (mut rx, mut pulse) = (tab.view.subscribe(), app.tabs.pulse.subscribe());
    let _ = tokio::time::timeout(Duration::from_secs(25), async {
        tokio::select! {
            _ = rx.wait_for(|v| Some(v.rev) != since) => {}
            _ = pulse.wait_for(|p| seen.is_some_and(|s| s != *p)) => {}
        }
    }).await;
    let v = rx.borrow().clone();
    // Only the list of tabs changed: the build is not sent again
    if Some(v.rev) == since {
        return tabs(json!({"tab": tab.id, "rev": v.rev}));
    }
    tabs(json!({"tab": tab.id, "rev": v.rev, "state": v.state, "plan": v.plan}))
}

/// Which picture is where: the tree's own index of its texture files.
async fn art_index(State(app): Shared, UrlPath(tree): UrlPath<String>) -> Response {
    if !is_plain(&tree) {
        return StatusCode::NOT_FOUND.into_response();
    }
    let index = std::fs::read(app.trees.join(tree).join("tree.json")).ok().and_then(|b| serde_json::from_slice::<Value>(&b).ok());
    index.map_or(StatusCode::NOT_FOUND.into_response(), |t| Json(json!({"files": t["ddsCoords"], "classes": t["classes"]})).into_response())
}

fn is_plain(name: &str) -> bool {
    !name.is_empty() && name.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'-')
}

/// `layer` is a number or "all".
async fn art_file(State(app): Shared, UrlPath((tree, file, layer, mip)): UrlPath<(String, String, String, usize)>) -> Response {
    if !is_plain(&tree) || !is_plain(&file) {
        return StatusCode::NOT_FOUND.into_response();
    }
    let cache = app.store.art().join(&tree);
    let path = app.trees.join(tree).join(format!("{file}.dds.zst"));
    match tokio::task::spawn_blocking(move || art::cached(&path, layer.parse().ok(), mip, &cache)).await {
        Ok(Ok(png)) => ([(header::CONTENT_TYPE, "image/png"), (header::CACHE_CONTROL, "max-age=604800")], png).into_response(),
        Ok(Err(e)) => (StatusCode::NOT_FOUND, e).into_response(),
        Err(_) => StatusCode::INTERNAL_SERVER_ERROR.into_response(),
    }
}

async fn item_picture(State(app): Shared, UrlPath(name): UrlPath<String>) -> Response {
    picture(app.pictures.get(&name).await)
}

async fn gem_picture(State(app): Shared, UrlPath(name): UrlPath<String>) -> Response {
    picture(app.pictures.gem(&name).await)
}

fn picture(found: Option<Vec<u8>>) -> Response {
    match found {
        Some(webp) => ([(header::CONTENT_TYPE, "image/webp"), (header::CACHE_CONTROL, "max-age=604800")], webp).into_response(),
        None => StatusCode::NOT_FOUND.into_response(),
    }
}

/// The sandbox keeps a report, a page an agent wrote, from calling the studio's own API.
async fn report(State(app): Shared, UrlPath(name): UrlPath<String>) -> Response {
    match app.store.report(&name) {
        Some(page) => ([(header::CONTENT_TYPE, "text/html; charset=utf-8"), (header::CONTENT_SECURITY_POLICY, "sandbox allow-scripts allow-modals")], page).into_response(),
        None => StatusCode::NOT_FOUND.into_response(),
    }
}

async fn mcp_post(State(app): Shared, headers: HeaderMap, body: Bytes) -> Response {
    let refuse = |code: i32, message: &str| (StatusCode::BAD_REQUEST, Json(json!({"jsonrpc": "2.0", "id": null, "error": {"code": code, "message": message}}))).into_response();
    let Ok(msg) = serde_json::from_slice::<Value>(&body) else { return refuse(-32700, "Parse error") };
    if !msg.is_object() {
        return refuse(-32600, "Send one JSON-RPC message at a time");
    }
    // The session id only carries the program's name, to show on the page who did what
    let fresh = (msg["method"] == "initialize").then(|| agents::session_for(msg["params"]["clientInfo"]["name"].as_str().unwrap_or("")));
    let session = fresh.as_deref().or_else(|| headers.get("mcp-session-id")?.to_str().ok()).unwrap_or("");
    match mcp::handle(&app, msg, session).await {
        Some(v) => match &fresh {
            Some(id) => ([("mcp-session-id", id.as_str())], Json(v)).into_response(),
            None => Json(v).into_response(),
        },
        None => StatusCode::ACCEPTED.into_response(),
    }
}

/// The folder that holds `studio/pob-shim`, `pob2` and the builds: next to a released studio.exe, or the source folder in a debug build.
fn home(exe: &Path) -> Option<PathBuf> {
    let beside = exe.parent().map(Path::to_owned);
    #[cfg(debug_assertions)]
    let dirs = [beside, Some(Path::new(env!("CARGO_MANIFEST_DIR")).join(".."))];
    #[cfg(not(debug_assertions))]
    let dirs = [beside];
    dirs.into_iter().flatten().find(|d| d.join("studio/pob-shim").is_dir())
}

/// Opened by a player (double click or shortcut) and not by a script: the page opens by itself, and errors wait to be read.
fn by_hand() -> bool {
    !cfg!(debug_assertions) && !std::env::args().any(|a| a == "--no-open")
}

fn open_page(url: &str) {
    if by_hand() {
        let _ = std::process::Command::new("explorer.exe").arg(url).spawn();
    }
}

/// Is the program on this port a studio already?
async fn is_studio(url: String) -> bool {
    let get = move || ureq::get(&url).config().timeout_global(Some(Duration::from_secs(3))).build().call().ok()?.body_mut().read_to_string().ok();
    tokio::task::spawn_blocking(get).await.ok().flatten().is_some_and(|page| page.contains("<title>PoE2 Studio</title>"))
}

/// Brings `pob2` to the version of the player's own Path of Building. Without it the last copy is used.
fn refresh_pob(root: &Path) {
    let script = root.join("scripts/sync-pob.ps1");
    // `npm run studio` has done this already for a debug build
    if !cfg!(debug_assertions) && script.is_file() {
        let _ = std::process::Command::new("powershell.exe").args(["-NoProfile", "-ExecutionPolicy", "Bypass", "-File"]).arg(script).arg("-IfChanged").status();
    }
}

#[tokio::main]
async fn main() -> std::process::ExitCode {
    let Err(e) = run().await else { return std::process::ExitCode::SUCCESS };
    eprintln!("\n{e}");
    if by_hand() && std::io::stdin().is_terminal() {
        eprintln!("\nกด Enter เพื่อปิด");
        let _ = std::io::stdin().read_line(&mut String::new());
    }
    std::process::ExitCode::FAILURE
}

async fn run() -> Result<(), String> {
    let exe = std::env::current_exe().map_err(|e| e.to_string())?;
    let root = home(&exe).ok_or("ไม่พบไฟล์ประกอบของ studio: แตก zip ทั้งไฟล์ก่อน แล้วเปิดจากโฟลเดอร์นั้น")?;
    let port = std::env::var("STUDIO_PORT").ok().and_then(|p| p.parse().ok()).unwrap_or(7788u16);
    let url = format!("http://127.0.0.1:{port}");
    // Bind first: a second copy stops here instead of starting another engine
    let listener = match tokio::net::TcpListener::bind(("127.0.0.1", port)).await {
        Ok(l) => l,
        Err(_) if is_studio(url.clone()).await => {
            println!("Studio เปิดอยู่แล้ว: {url}");
            open_page(&url);
            return Ok(());
        }
        Err(e) => return Err(format!("เปิดพอร์ต {port} ไม่ได้ อาจมีโปรแกรมอื่นใช้อยู่ ({e})")),
    };
    println!("กำลังเปิด PoE2 Studio…");
    refresh_pob(&root);
    let pob = root.join("pob2").canonicalize().map_err(|_| "ยังไม่มีข้อมูล Path of Building (pob2 is missing): เปิด Install.cmd หรือรัน scripts/sync-pob.ps1")?;
    // LuaJIT and PoB do not take the \\?\ form canonicalize gives
    let pob = Path::new(pob.to_string_lossy().trim_start_matches(r"\\?\")).to_owned();
    let trees = pob.join("TreeData");
    let store = store::Store::new(&root);
    let app = Arc::new(App { agents: agents::Agents::new(store.settings()), pictures: pictures::Pictures::new(store.pictures()), tabs: tabs::Tabs::new(store.tabs(), |id| store.session(id)["name"].as_str().unwrap_or("").to_owned()), pob, shim: root.join("studio/pob-shim"), trees, store });
    let first = app.tabs.get(None).ok_or("no tab")?;
    let state = app.call(&first, "state", Value::Null).await?;
    println!("Studio: {url}  (MCP: /mcp, Path of Building {})", state["pob"].as_str().unwrap_or("?"));
    if by_hand() {
        println!("เปิดหน้าต่างนี้ค้างไว้ระหว่างใช้งาน ปิดหน้าต่างเมื่อเลิกใช้");
    }
    let router = Router::new()
        .route("/", get(|h: HeaderMap| async move { ([(header::CACHE_CONTROL, "no-store")], Html(words::page(&h))) }))
        .route("/app.js", get(|h: HeaderMap| async move { ([(header::CONTENT_TYPE, "text/javascript"), (header::CACHE_CONTROL, "no-store")], words::script(&h)) }))
        .route("/style.css", get(|| async { ([(header::CONTENT_TYPE, "text/css")], include_str!("../web/style.css")) }))
        .route("/art/{tree}", get(art_index))
        .route("/art/{tree}/{file}/{layer}/{mip}", get(art_file))
        .route("/item/{name}", get(item_picture))
        .route("/gem/{name}", get(gem_picture))
        .route("/report/{name}", get(report))
        .route("/api/view", get(view))
        .route("/api/{name}", post(api))
        .route("/mcp", post(mcp_post))
        .layer(middleware::from_fn(local_only))
        .with_state(app);
    open_page(&url); // the port is already listening: the page waits for the line below
    axum::serve(listener, router).await.map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn art_names_cannot_leave_the_folder() {
        assert!(is_plain("1_0") && is_plain("skills_128_128_BC1"));
        assert!(!is_plain("..") && !is_plain("a/b") && !is_plain("a\\b") && !is_plain("c:") && !is_plain(""));
    }

    #[test]
    fn a_released_studio_uses_the_folder_it_is_in() {
        let dir = std::env::temp_dir().join(format!("studio-home-{}", std::process::id()));
        std::fs::create_dir_all(dir.join("studio/pob-shim")).unwrap();
        assert_eq!(home(&dir.join("studio.exe")), Some(dir.clone()));
        std::fs::remove_dir_all(&dir).unwrap();
        assert!(home(&dir.join("studio.exe")).is_some_and(|d| d.join("pob2").is_dir() || d.join("studio/web").is_dir()), "a debug build falls back to the source folder");
    }

    #[test]
    fn only_local_pages_get_in() {
        let ok = |host: &str, origin: Option<&str>| {
            let mut h = HeaderMap::new();
            h.insert(header::HOST, host.parse().unwrap());
            if let Some(o) = origin {
                h.insert(header::ORIGIN, o.parse().unwrap());
            }
            is_local(&h)
        };
        assert!(ok("127.0.0.1:7788", None));
        assert!(ok("localhost:7788", Some("http://localhost:7788")));
        assert!(!ok("127.0.0.1:7788", Some("https://evil.example")));
        assert!(!ok("127.0.0.1:7788", Some("http://localhost:3000")));
        assert!(!ok("evil.example:7788", Some("http://evil.example:7788")));
    }
}
