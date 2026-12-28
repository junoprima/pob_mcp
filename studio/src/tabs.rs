//! The builds open at once. Each tab has its own engine, started when the tab is first used, and each chat stays in one tab.
use crate::View;
use crate::engine::Engine;
use serde_json::{Value, json};
use std::path::PathBuf;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex, MutexGuard};
use tokio::sync::{OnceCell, watch};

/// shortcut: one PoB engine takes 0.5 to 1 GB of memory, so the number is fixed; make it a setting when someone asks for more
pub const MOST: usize = 4;

pub struct Tab {
    /// Never given to another tab: a chat that worked in a closed one must not land in someone else's build.
    pub id: u64,
    pub engine: OnceCell<Engine>,
    pub view: watch::Sender<View>,
    /// One change at a time, so a plan always belongs to the build it was made for.
    pub turn: tokio::sync::Mutex<()>,
    /// The build's name while the tab sleeps.
    asleep: String,
}

impl Tab {
    fn new(id: u64, name: String) -> Arc<Self> {
        // Counts from the clock, so a page left open over a restart sees that its number is old
        let rev = std::time::UNIX_EPOCH.elapsed().map_or(0, |t| t.as_millis() as u64);
        Arc::new(Tab { id, engine: OnceCell::new(), view: watch::Sender::new(View { rev, ..View::default() }), turn: tokio::sync::Mutex::new(()), asleep: name })
    }

    pub fn name(&self) -> String {
        self.view.borrow().state["name"].as_str().unwrap_or(&self.asleep).to_owned()
    }
}

struct Inner {
    next: u64,
    open: Vec<Arc<Tab>>,
    /// Which chat (its session id) works in which tab, the latest last.
    chats: Vec<(String, u64)>,
}

pub struct Tabs {
    inner: Mutex<Inner>,
    /// Moves when a tab opens, closes or is renamed, or a chat changes its tab.
    pub pulse: watch::Sender<u64>,
    /// The tab a page opened last: where a new chat begins.
    pub shown: AtomicU64,
    file: PathBuf,
}

impl Tabs {
    /// `name_of` tells the name of the build kept for a tab.
    pub fn new(file: PathBuf, name_of: impl Fn(u64) -> String) -> Self {
        let kept: Value = std::fs::read(&file).ok().and_then(|b| serde_json::from_slice(&b).ok()).unwrap_or_default();
        let mut ids: Vec<u64> = kept["tabs"].as_array().into_iter().flatten().filter_map(Value::as_u64).take(MOST).collect();
        if ids.is_empty() {
            ids.push(1);
        }
        let chats = kept["chats"].as_array().into_iter().flatten().filter_map(|c| Some((c[0].as_str()?.to_owned(), c[1].as_u64()?))).collect();
        let next = ids.iter().max().map_or(2, |m| m + 1).max(kept["next"].as_u64().unwrap_or(0));
        let shown = AtomicU64::new(ids[0]);
        let open = ids.into_iter().map(|id| Tab::new(id, name_of(id))).collect();
        Tabs { inner: Mutex::new(Inner { next, open, chats }), pulse: watch::Sender::new(0), shown, file }
    }

    fn lock(&self) -> MutexGuard<'_, Inner> {
        self.inner.lock().unwrap_or_else(|e| e.into_inner())
    }

    fn keep(&self, s: &Inner) {
        let ids: Vec<_> = s.open.iter().map(|t| t.id).collect();
        let done = self.file.parent().map_or(Ok(()), std::fs::create_dir_all).and_then(|()| std::fs::write(&self.file, json!({"next": s.next, "tabs": ids, "chats": s.chats}).to_string()));
        if let Err(e) = done {
            eprintln!("tabs not kept: {e}");
        }
        self.pulse.send_modify(|p| *p += 1);
    }

    /// Without an id: the first tab.
    pub fn get(&self, id: Option<u64>) -> Option<Arc<Tab>> {
        let s = self.lock();
        id.map_or_else(|| s.open.first(), |id| s.open.iter().find(|t| t.id == id)).cloned()
    }

    pub fn open(&self) -> Result<Arc<Tab>, String> {
        let mut s = self.lock();
        if s.open.len() >= MOST {
            return Err(format!("Up to {MOST} tabs can be open: close one first"));
        }
        let tab = Tab::new(s.next, String::new());
        s.next += 1;
        s.open.push(tab.clone());
        self.keep(&s);
        Ok(tab)
    }

    /// `put_away` keeps its build; when that fails the tab stays open.
    pub fn close(&self, id: u64, put_away: impl FnOnce() -> Result<(), String>) -> Result<(), String> {
        let mut s = self.lock();
        if s.open.len() < 2 {
            return Err("This is the last tab: it stays open".into());
        }
        put_away()?;
        s.open.retain(|t| t.id != id);
        self.keep(&s);
        Ok(())
    }

    pub fn move_chat(&self, session: &str, id: u64) -> Result<(), String> {
        let mut s = self.lock();
        if !s.open.iter().any(|t| t.id == id) {
            return Err(format!("There is no tab {id}"));
        }
        s.chats.retain(|(c, _)| c != session);
        s.chats.push((session.to_owned(), id));
        let old = s.chats.len().saturating_sub(40);
        s.chats.drain(..old);
        self.keep(&s);
        Ok(())
    }

    pub fn of_chat(&self, session: &str) -> Option<u64> {
        self.lock().chats.iter().find(|(c, _)| c == session).map(|(_, id)| *id)
    }

    /// The tab of a chat. It begins in the one the player looks at and stays there, whatever the page shows later.
    pub fn for_chat(&self, session: &str) -> Result<Arc<Tab>, String> {
        if let Some(id) = self.of_chat(session) {
            return self.get(Some(id)).ok_or("The tab this chat worked in was closed. Ask the player which build to go on with, then choose it: studio_tabs lists them, use takes one".into());
        }
        let tab = self.get(Some(self.shown.load(Ordering::Relaxed))).or_else(|| self.get(None)).ok_or("No tab is open")?;
        self.move_chat(session, tab.id)?;
        Ok(tab)
    }

    /// `live`: sessions of the chats to name.
    pub fn list(&self, live: &[String]) -> Value {
        let s = self.lock();
        let chats = |id| s.chats.iter().filter(|(c, t)| *t == id && live.contains(c)).map(|(c, _)| crate::agents::client_of(c)).collect::<Vec<_>>();
        s.open.iter().map(|t| json!({"id": t.id, "name": t.name(), "awake": t.engine.initialized(), "chats": chats(t.id)})).collect()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_closed_tabs_number_is_never_given_again() {
        let file = std::env::temp_dir().join(format!("studio-tabs-{}.json", std::process::id()));
        let tabs = Tabs::new(file.clone(), |_| String::new());
        let two = tabs.open().unwrap().id;
        tabs.move_chat("claude.1", two).unwrap();
        tabs.close(two, || Ok(())).unwrap();
        let again = Tabs::new(file.clone(), |_| String::new());
        assert!(again.for_chat("claude.1").is_err());
        assert_ne!(again.open().unwrap().id, two);
        std::fs::remove_file(file).unwrap();
    }
}
