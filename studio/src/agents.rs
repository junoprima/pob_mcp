//! Who drives the build over MCP: what the page shows about it, and the player's switch to stop changes.
use serde_json::{Value, json};
use std::collections::VecDeque;
use std::fs;
use std::path::PathBuf;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Mutex, MutexGuard};
use std::time::{Duration, UNIX_EPOCH};

struct State {
    edits: bool,
    /// Session id of each chat, and when it last did something.
    clients: Vec<(String, u64)>,
    calls: VecDeque<Value>,
}

pub struct Agents {
    state: Mutex<State>,
    file: PathBuf,
}

fn now() -> u64 {
    UNIX_EPOCH.elapsed().map_or(0, |t| t.as_millis() as u64)
}

impl Agents {
    /// The switch is kept in `file`: turned off, it stays off after a restart.
    pub fn new(file: PathBuf) -> Self {
        let edits = fs::read(&file).ok().and_then(|b| serde_json::from_slice::<Value>(&b).ok()).is_none_or(|v| v["agent_edits"] != false);
        Agents { state: Mutex::new(State { edits, clients: Vec::new(), calls: VecDeque::new() }), file }
    }

    fn lock(&self) -> MutexGuard<'_, State> {
        self.state.lock().unwrap_or_else(|e| e.into_inner())
    }

    pub fn may(&self, reads: bool) -> bool {
        reads || self.lock().edits
    }

    pub fn allow(&self, edits: bool) -> Result<(), String> {
        if let Some(dir) = self.file.parent() {
            fs::create_dir_all(dir).map_err(|e| e.to_string())?;
        }
        fs::write(&self.file, json!({"agent_edits": edits}).to_string()).map_err(|e| format!("the setting was not kept: {e}"))?;
        self.lock().edits = edits;
        Ok(())
    }

    pub fn connected(&self, session: &str) {
        let mut s = self.lock();
        s.clients.retain(|(chat, _)| chat != session);
        s.clients.insert(0, (session.into(), now()));
        s.clients.truncate(8);
    }

    pub fn note(&self, session: &str, tool: &str, took: Duration, error: Option<&String>) {
        self.connected(session);
        let mut s = self.lock();
        s.calls.push_front(json!({"client": client_of(session), "session": session, "tool": tool, "at": now(), "ms": took.as_millis() as u64, "error": error}));
        s.calls.truncate(30);
    }

    /// The chats that did something in the last ten minutes.
    pub fn live(&self) -> Vec<String> {
        self.lock().clients.iter().filter(|(_, at)| now() - at < 600_000).map(|(chat, _)| chat.clone()).collect()
    }

    /// `tab_of` tells where a chat works.
    pub fn view(&self, tab_of: impl Fn(&str) -> Option<u64>) -> Value {
        let s = self.lock();
        let clients: Vec<_> = s.clients.iter().map(|(chat, at)| json!({"name": client_of(chat), "session": chat, "tab": tab_of(chat), "at": at})).collect();
        json!({"edits": s.edits, "clients": clients, "calls": s.calls, "now": now()})
    }
}

/// The name in a session id we handed out ("name.number"); it needs no memory, so it survives a restart.
pub fn client_of(session: &str) -> &str {
    session.rsplit_once('.').map_or("agent", |(name, _)| name)
}

/// From the clock, and never the same twice: each chat has its own tab.
pub fn session_for(name: &str) -> String {
    static LAST: AtomicU64 = AtomicU64::new(0);
    let at = now();
    let last = LAST.try_update(Ordering::Relaxed, Ordering::Relaxed, |last| Some(at.max(last + 1))).unwrap_or(0);
    let number = at.max(last + 1);
    let name: String = name.chars().filter(|c| c.is_ascii_alphanumeric() || matches!(c, '-' | '_')).take(40).collect();
    format!("{}.{}", if name.is_empty() { "agent" } else { &name }, number)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_switch_stops_changes_and_is_remembered() {
        let file = std::env::temp_dir().join(format!("studio-agents-{}.json", std::process::id()));
        let agents = Agents::new(file.clone());
        assert!(agents.may(false));
        agents.allow(false).unwrap();
        assert!(!agents.may(false) && agents.may(true));
        assert!(!Agents::new(file.clone()).may(false));
        fs::remove_file(file).unwrap();
        assert_eq!(client_of(&session_for("claude code<x>")), "claudecodex");
        assert_eq!(client_of("junk"), "agent");
        let ids: std::collections::HashSet<_> = (0..1000).map(|_| session_for("claude")).collect();
        assert_eq!(ids.len(), 1000, "two chats that connect at the same moment are two chats");
    }
}
