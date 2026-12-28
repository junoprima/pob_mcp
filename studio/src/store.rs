//! The build of the last session, and builds saved by name in builds/ (Path of Building opens them too).
use serde_json::{Value, json};
use std::fs;
use std::io::Write;
use std::path::{Path, PathBuf};

pub struct Store {
    builds: PathBuf,
    reports: PathBuf,
    session: PathBuf,
    /// Asks Windows where the player's PoB keeps its builds.
    finder: PathBuf,
    theirs: std::sync::OnceLock<PathBuf>,
}

impl Store {
    pub fn new(project: &Path) -> Self {
        Store { builds: project.join("builds"), reports: project.join("reports"), session: project.join(".data").join("studio-session.json"), finder: project.join("scripts/pob-builds.ps1"), theirs: std::sync::OnceLock::new() }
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

    /// Which tabs are open and which chat works in which.
    pub fn tabs(&self) -> PathBuf {
        self.session.with_file_name("studio-tabs.json")
    }

    /// The build of a tab. The first tab keeps the file of the versions that had only one.
    fn of_tab(&self, tab: u64) -> PathBuf {
        if tab == 1 { self.session.clone() } else { self.session.with_file_name(format!("studio-session-{tab}.json")) }
    }

    fn closed_file(&self) -> PathBuf {
        self.session.with_file_name("studio-closed-tab.json")
    }

    /// The build of a closed tab stays until the next one is closed.
    pub fn close_tab(&self, tab: u64) -> Result<(), String> {
        match fs::rename(self.of_tab(tab), self.closed_file()) {
            Err(e) if e.kind() != std::io::ErrorKind::NotFound => Err(format!("The build of this tab could not be kept, so it stays open: {e}")),
            _ => Ok(()),
        }
    }

    pub fn closed_name(&self) -> Option<String> {
        let v: Value = serde_json::from_slice(&fs::read(self.closed_file()).ok()?).ok()?;
        v["name"].as_str().map(str::to_owned)
    }

    pub fn reopen(&self, tab: u64) -> Result<(), String> {
        fs::rename(self.closed_file(), self.of_tab(tab)).map_err(|_| "There is no closed tab to bring back".into())
    }

    pub fn session(&self, tab: u64) -> Value {
        fs::read(self.of_tab(tab)).ok().and_then(|b| serde_json::from_slice(&b).ok()).unwrap_or_default()
    }

    pub fn keep_session(&self, tab: u64, build: &Value) {
        let file = self.of_tab(tab);
        let tmp = file.with_extension("tmp");
        let done = fs::create_dir_all(self.session.parent().unwrap_or(Path::new(".")))
            .and_then(|()| fs::write(&tmp, build.to_string()))
            .and_then(|()| fs::rename(&tmp, &file));
        if let Err(e) = done {
            eprintln!("session not kept: {e}");
        }
    }

    /// A session that does not open (another PoB version, a damaged file) is kept beside the new one, not lost.
    pub fn set_session_aside(&self, tab: u64) {
        let file = self.of_tab(tab);
        if !file.exists() {
            return;
        }
        let secs = std::time::UNIX_EPOCH.elapsed().map_or(0, |t| t.as_secs());
        let aside = self.session.with_file_name(format!("studio-session-unopened-{secs}.json"));
        match fs::rename(&file, &aside) {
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

    /// The same builds with what a card shows of each, read from the file: PoB saves its numbers in it.
    pub fn cards(&self) -> Value {
        let list = self.list();
        let names = list.as_array().into_iter().flatten().filter_map(Value::as_str);
        json!(names.filter_map(|name| {
            card_of(&self.builds.join(format!("{name}.xml")), name)
        }).collect::<Vec<_>>())
    }

    /// Takes a build off the list. The file is kept aside, so this can be taken back.
    pub fn remove(&self, name: &str) -> Result<String, String> {
        self.read(name)?;
        let aside = self.aside();
        fs::create_dir_all(&aside).map_err(|e| e.to_string())?;
        let id = free(&aside, name, "")?;
        fs::rename(self.builds.join(format!("{name}.xml")), aside.join(format!("{id}.xml"))).map(|()| id).map_err(|e| e.to_string())
    }

    /// Brings back a removed build. When its name is in use by now it gets a number.
    pub fn restore(&self, id: &str) -> Result<String, String> {
        let file = self.aside().join(format!("{id}.xml"));
        if !is_name(id) || !file.is_file() {
            return Err("There is no removed build of this name".into());
        }
        let name = free(&self.builds, id, "")?;
        fs::rename(file, self.builds.join(format!("{name}.xml"))).map(|()| name).map_err(|e| e.to_string())
    }

    pub fn rename(&self, name: &str, to: &str) -> Result<String, String> {
        self.read(name)?;
        let to = free(&self.builds, &clean(to), name)?;
        if to == name {
            return Ok(to);
        }
        fs::rename(self.builds.join(format!("{name}.xml")), self.builds.join(format!("{to}.xml"))).map(|()| to).map_err(|e| e.to_string())
    }

    fn aside(&self) -> PathBuf {
        self.session.with_file_name("removed-builds")
    }

    /// Where the player's own PoB saves builds. Nothing is ever written there.
    fn theirs(&self) -> Option<&Path> {
        if self.theirs.get().is_none() {
            let dir = if let Some(set) = std::env::var_os("POB_MCP_BUILDS_DIR") {
                PathBuf::from(set)
            } else if self.finder.is_file() {
                let said = std::process::Command::new("powershell.exe").args(["-NoProfile", "-ExecutionPolicy", "Bypass", "-File"]).arg(&self.finder).output().ok()?;
                PathBuf::from(String::from_utf8(said.stdout).ok()?.trim())
            } else {
                return None;
            };
            // Only a folder that is there is remembered: PoB makes it with its first save
            if dir.is_dir() {
                let _ = self.theirs.set(dir);
            }
        }
        self.theirs.get().map(PathBuf::as_path)
    }

    /// The builds in it and its subfolders, newest first: name with subfolder, and file.
    fn their_files(root: &Path) -> Vec<(String, PathBuf)> {
        let (mut found, mut dirs) = (Vec::new(), vec![(root.to_owned(), 0)]);
        while let Some((dir, depth)) = dirs.pop() {
            for f in fs::read_dir(dir).into_iter().flatten().flatten() {
                let (path, kind) = (f.path(), f.file_type());
                if kind.as_ref().is_ok_and(|k| k.is_dir()) && depth < 3 {
                    dirs.push((path, depth + 1));
                } else if kind.is_ok_and(|k| k.is_file()) && path.extension().is_some_and(|e| e.eq_ignore_ascii_case("xml")) {
                    let name = path.strip_prefix(root).ok().and_then(|p| p.with_extension("").to_str().map(|p| p.replace('\\', "/")));
                    if let (Some(name), Ok(at)) = (name, f.metadata().and_then(|m| m.modified())) {
                        found.push((at, name, path));
                    }
                }
            }
        }
        found.sort_by(|a, b| b.cmp(a));
        found.into_iter().take(300).map(|(_, name, path)| (name, path)).collect()
    }

    pub fn their_cards(&self) -> Value {
        let root = self.theirs();
        let cards: Vec<_> = root.map(Self::their_files).unwrap_or_default().iter().filter_map(|(name, file)| card_of(file, name)).collect();
        json!({"folder": root.map(|d| d.to_string_lossy()), "builds": cards})
    }

    /// Only a build that is on the list can be read.
    pub fn read_theirs(&self, name: &str) -> Result<String, String> {
        let file = self.theirs().map(Self::their_files).unwrap_or_default().into_iter().find(|(n, _)| n == name).ok_or("PoB has no saved build of this name")?.1;
        fs::read_to_string(file).map_err(|e| e.to_string())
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
        is_name(name).then(|| fs::read(self.reports.join(format!("{name}.html"))).ok())?
    }

    pub fn read(&self, name: &str) -> Result<String, String> {
        if !is_name(name) {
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

/// This name, or with the first number that is free in the folder. The build that has `own` now may keep it.
fn free(dir: &Path, name: &str, own: &str) -> Result<String, String> {
    (1..1000).map(|n| if n == 1 { name.to_owned() } else { format!("{name} {n}") }).find(|n| n.to_lowercase() == own.to_lowercase() || !dir.join(format!("{n}.xml")).exists()).ok_or_else(|| "Too many builds have this name".into())
}

fn card_of(file: &Path, name: &str) -> Option<Value> {
    let at = fs::metadata(file).ok()?.modified().ok()?.duration_since(std::time::UNIX_EPOCH).map_or(0, |t| t.as_secs());
    let mut card = card(&fs::read_to_string(file).ok()?);
    card["name"] = json!(name);
    card["at"] = json!(at);
    Some(card)
}

/// The opening tags with this name, in order.
fn tags<'a>(xml: &'a str, name: &str) -> impl Iterator<Item = &'a str> {
    let open = format!("<{name}");
    xml.split('<').scan(0, move |at, piece| {
        let start = *at;
        *at += piece.len() + 1;
        Some((start, piece))
    }).filter_map(move |(start, piece)| {
        let tag = xml.get(start.checked_sub(1)?..start + piece.len())?;
        let rest = tag.strip_prefix(open.as_str())?;
        rest.starts_with([' ', '>', '/', '\r', '\n', '\t']).then_some(tag)
    })
}

fn attr(tag: &str, name: &str) -> Option<String> {
    let from = tag.find(&format!(" {name}=\""))? + name.len() + 3;
    Some(plain(tag[from..].split('"').next()?))
}

fn plain(text: &str) -> String {
    text.replace("&lt;", "<").replace("&gt;", ">").replace("&quot;", "\"").replace("&apos;", "'").replace("&amp;", "&")
}

/// What stands between the opening tag with this id and its end.
fn block<'a>(xml: &'a str, name: &str, id: &str) -> Option<&'a str> {
    let tag = tags(xml, name).find(|t| attr(t, "id").as_deref() == Some(id))?;
    let from = tag.as_ptr() as usize - xml.as_ptr() as usize;
    xml[from..].split(&format!("</{name}>")).next()
}

/// Who a saved build is: class, level, main skill, body armour, weapon and the numbers it was saved with. What is missing stays null.
fn card(xml: &str) -> Value {
    let build = tags(xml, "Build").next().unwrap_or("");
    let stats: serde_json::Map<String, Value> = tags(xml, "PlayerStat")
        .filter_map(|t| Some((attr(t, "stat")?, attr(t, "value")?.parse::<f64>().ok()?)))
        .filter(|(k, _)| matches!(k.as_str(), "CombinedDPS" | "TotalEHP" | "Life" | "EnergyShield"))
        .map(|(k, v)| (k, json!(v)))
        .collect();
    let set = tags(xml, "Items").next().and_then(|t| attr(t, "activeItemSet")).and_then(|id| block(xml, "ItemSet", &id));
    let worn = |slot: &str| {
        let id = tags(set?, "Slot").find(|t| attr(t, "name").as_deref() == Some(slot)).and_then(|t| attr(t, "itemId"))?;
        let mut lines = block(xml, "Item", &id)?.lines().skip(1).map(|l| plain(l.trim()));
        let rarity = lines.find_map(|l| l.strip_prefix("Rarity: ").map(str::to_owned))?;
        let name = lines.next()?;
        // Only rares and uniques have a name of their own above the base
        let base = if matches!(rarity.as_str(), "RARE" | "UNIQUE" | "RELIC") { lines.next()? } else { name.clone() };
        Some(json!({"name": name, "base": base, "rarity": rarity}))
    };
    let skills = tags(xml, "Skills").next().and_then(|t| attr(t, "activeSkillSet")).and_then(|id| block(xml, "SkillSet", &id));
    let group = attr(build, "mainSocketGroup").and_then(|n| n.parse::<usize>().ok()).unwrap_or(1);
    let skill = skills.and_then(|s| s.split("<Skill ").nth(group)).and_then(|g| {
        tags(g, "Gem").find(|t| !attr(t, "skillId").unwrap_or_default().starts_with("Support")).and_then(|t| attr(t, "nameSpec"))
    });
    let spec = tags(xml, "Tree").next().and_then(|t| attr(t, "activeSpec")).and_then(|n| n.parse::<usize>().ok()).unwrap_or(1);
    json!({
        "class": attr(build, "className"),
        "ascendancy": attr(build, "ascendClassName").filter(|a| a != "None"),
        "level": attr(build, "level").and_then(|l| l.parse::<u32>().ok()),
        "tree": tags(xml, "Spec").nth(spec.max(1) - 1).and_then(|t| attr(t, "treeVersion")),
        "skill": skill,
        "stats": stats,
        "armour": worn("Body Armour"),
        "weapon": worn("Weapon 1"),
    })
}

/// Can stand in a file name on Windows, and cannot lead to another folder.
fn is_safe(c: char) -> bool {
    !c.is_control() && !r#"<>:"/\|?*"#.contains(c)
}

/// The name of a file that may be here. Wider than what `clean` makes: with a number added, or saved by PoB, a name can be longer.
fn is_name(name: &str) -> bool {
    !name.is_empty() && name.chars().all(is_safe)
}

/// The name to save under.
fn clean(name: &str) -> String {
    let name: String = name.chars().filter(|c| is_safe(*c)).take(80).collect();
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
        assert!(store.session(1).is_null());
        store.keep_session(1, &json!({"name": "x"}));
        assert_eq!(store.session(1)["name"], "x");
        store.set_session_aside(1);
        assert!(store.session(1).is_null());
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
