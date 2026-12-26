//! The build of the last session, and builds saved by name in builds/ (Path of Building opens them too).
use serde_json::{Value, json};
use std::fs;
use std::io::Write;
use std::path::{Path, PathBuf};

pub struct Store {
    builds: PathBuf,
    reports: PathBuf,
    session: PathBuf,
}

impl Store {
    pub fn new(project: &Path) -> Self {
        Store { builds: project.join("builds"), reports: project.join("reports"), session: project.join(".data").join("studio-session.json") }
    }

    /// Where decoded artwork is kept.
    pub fn art(&self) -> PathBuf {
        self.session.with_file_name("studio-art")
    }

    /// Where item pictures are kept.
    pub fn pictures(&self) -> PathBuf {
        self.session.with_file_name("studio-items")
    }

    /// The page's own settings.
    pub fn settings(&self) -> PathBuf {
        self.session.with_file_name("studio-settings.json")
    }

    pub fn session(&self) -> Value {
        fs::read(&self.session).ok().and_then(|b| serde_json::from_slice(&b).ok()).unwrap_or_default()
    }

    pub fn keep_session(&self, build: &Value) {
        let tmp = self.session.with_extension("tmp");
        let done = fs::create_dir_all(self.session.parent().unwrap_or(Path::new(".")))
            .and_then(|()| fs::write(&tmp, build.to_string()))
            .and_then(|()| fs::rename(&tmp, &self.session));
        if let Err(e) = done {
            eprintln!("session not kept: {e}");
        }
    }

    /// A session that does not open (another PoB version, a damaged file) is kept beside the new one, not lost.
    pub fn set_session_aside(&self) {
        if !self.session.exists() {
            return;
        }
        let secs = std::time::UNIX_EPOCH.elapsed().map_or(0, |t| t.as_secs());
        let aside = self.session.with_file_name(format!("studio-session-unopened-{secs}.json"));
        match fs::rename(&self.session, &aside) {
            Ok(()) => eprintln!("The last session did not open. It is kept in {}", aside.display()),
            Err(e) => eprintln!("The last session did not open and could not be set aside: {e}"),
        }
    }

    /// Names, newest first.
    pub fn list(&self) -> Value {
        let mut found: Vec<_> = fs::read_dir(&self.builds)
            .into_iter()
            .flatten()
            .flatten()
            .filter(|f| f.path().extension().is_some_and(|e| e == "xml"))
            .filter_map(|f| Some((f.metadata().ok()?.modified().ok()?, f.path().file_stem()?.to_str()?.to_string())))
            .collect();
        found.sort_by(|a, b| b.cmp(a));
        json!(found.into_iter().map(|(_, name)| name).collect::<Vec<_>>())
    }

    /// Reports the agents wrote, newest first: what each says at the top, and when it was made.
    pub fn reports(&self) -> Value {
        let mut found: Vec<_> = fs::read_dir(&self.reports)
            .into_iter()
            .flatten()
            .flatten()
            .filter(|f| f.path().extension().is_some_and(|e| e == "html"))
            .filter_map(|f| Some((f.metadata().ok()?.modified().ok()?, f.path())))
            .collect();
        found.sort_by(|a, b| b.cmp(a));
        json!(found.into_iter().filter_map(|(at, page)| {
            let plan: Value = fs::read(page.with_extension("json")).ok().and_then(|b| serde_json::from_slice(&b).ok()).unwrap_or_default();
            let secs = at.duration_since(std::time::UNIX_EPOCH).map_or(0, |t| t.as_secs());
            Some(json!({"name": page.file_stem()?.to_str()?, "at": secs, "title": plan["title"], "subtitle": plan["subtitle"], "verdict": plan["verdict"], "stats": plan["stats"]}))
        }).collect::<Vec<_>>())
    }

    pub fn report(&self, name: &str) -> Option<Vec<u8>> {
        (clean(name) == name).then(|| fs::read(self.reports.join(format!("{name}.html"))).ok())?
    }

    pub fn read(&self, name: &str) -> Result<String, String> {
        if clean(name) != name {
            return Err("This is not the name of a saved build".into());
        }
        fs::read_to_string(self.builds.join(format!("{name}.xml"))).map_err(|_| format!("There is no saved build {name}"))
    }

    /// Never overwrites: a name already used gets a number. Returns the name it was saved under.
    pub fn save(&self, name: &str, xml: &str) -> Result<String, String> {
        fs::create_dir_all(&self.builds).map_err(|e| e.to_string())?;
        let base = clean(name);
        for n in 1..1000 {
            let name = if n == 1 { base.clone() } else { format!("{base} {n}") };
            match fs::OpenOptions::new().write(true).create_new(true).open(self.builds.join(format!("{name}.xml"))) {
                Ok(mut f) => return f.write_all(xml.as_bytes()).map(|()| name).map_err(|e| e.to_string()),
                Err(e) if e.kind() == std::io::ErrorKind::AlreadyExists => {}
                Err(e) => return Err(e.to_string()),
            }
        }
        Err("Too many builds have this name".into())
    }
}

/// A name that is safe as a file name on Windows.
fn clean(name: &str) -> String {
    let name: String = name.chars().filter(|c| !c.is_control() && !r#"<>:"/\|?*"#.contains(*c)).take(80).collect();
    let name = name.trim().trim_end_matches('.').trim();
    if name.is_empty() { "build".into() } else { name.into() }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn saving_never_overwrites_or_leaves_the_folder() {
        let dir = std::env::temp_dir().join(format!("studio-store-{}", std::process::id()));
        let store = Store::new(&dir);
        assert_eq!(store.save("a/../b", "one").unwrap(), "a..b");
        assert_eq!(store.save("a..b", "two").unwrap(), "a..b 2");
        assert_eq!(store.read("a..b").unwrap(), "one");
        assert!(store.read("../a").is_err() && store.read("missing").is_err());
        assert!(store.session().is_null());
        store.keep_session(&json!({"name": "x"}));
        assert_eq!(store.session()["name"], "x");
        store.set_session_aside();
        assert!(store.session().is_null());
        assert_eq!(fs::read_dir(dir.join(".data")).unwrap().count(), 1);
        assert_eq!(store.reports(), json!([]));
        fs::create_dir_all(dir.join("reports")).unwrap();
        fs::write(dir.join("reports/one.html"), "page").unwrap();
        fs::write(dir.join("reports/one.json"), r#"{"title":"One"}"#).unwrap();
        fs::write(dir.join("reports/half.json"), "{}").unwrap();
        let list = store.reports();
        assert_eq!((list.as_array().unwrap().len(), &list[0]["name"], &list[0]["title"]), (1, &json!("one"), &json!("One")));
        assert!(store.report("one").is_some() && store.report("../reports/one").is_none() && store.report("two").is_none());
        fs::remove_dir_all(dir).unwrap();
    }
}
