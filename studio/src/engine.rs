//! Path of Building's calculation engine: its own LuaJIT (lua51.dll) on one dedicated thread.
use libloading::Library;
use serde_json::{Value, json};
use std::ffi::{CString, c_char, c_int, c_void};
use std::path::Path;
use std::sync::mpsc;
use tokio::sync::oneshot;

type L = *mut c_void;

struct Lua {
    state: L,
    loadbuffer: unsafe extern "C" fn(L, *const c_char, usize, *const c_char) -> c_int,
    pcall: unsafe extern "C" fn(L, c_int, c_int, c_int) -> c_int,
    pushlstring: unsafe extern "C" fn(L, *const c_char, usize),
    tolstring: unsafe extern "C" fn(L, c_int, *mut usize) -> *const c_char,
    settop: unsafe extern "C" fn(L, c_int),
    close: unsafe extern "C" fn(L),
    _lib: Library,
}

unsafe extern "system" {
    fn SetDllDirectoryW(path: *const u16) -> i32;
}

impl Lua {
    fn open(pob: &Path) -> Result<Self, String> {
        use std::os::windows::ffi::OsStrExt;
        let wide: Vec<u16> = pob.as_os_str().encode_wide().chain([0]).collect();
        // SAFETY: signatures are those of the Lua 5.1 C API; the library lives as long as the state.
        unsafe {
            SetDllDirectoryW(wide.as_ptr());
            let lib = Library::new(pob.join("lua51.dll")).map_err(|e| format!("lua51.dll: {e}"))?;
            macro_rules! sym {
                ($name:literal) => {
                    *lib.get(concat!($name, "\0").as_bytes()).map_err(|e| e.to_string())?
                };
            }
            let newstate: unsafe extern "C" fn() -> L = sym!("luaL_newstate");
            let openlibs: unsafe extern "C" fn(L) = sym!("luaL_openlibs");
            let state = newstate();
            if state.is_null() {
                return Err("LuaJIT did not start".into());
            }
            openlibs(state);
            Ok(Lua {
                state,
                loadbuffer: sym!("luaL_loadbuffer"),
                pcall: sym!("lua_pcall"),
                pushlstring: sym!("lua_pushlstring"),
                tolstring: sym!("lua_tolstring"),
                settop: sym!("lua_settop"),
                close: sym!("lua_close"),
                _lib: lib,
            })
        }
    }

    /// Runs a chunk with string arguments and returns its first result as a string.
    fn run(&self, code: &str, name: &str, args: &[&str]) -> Result<String, String> {
        let chunk = CString::new(format!("={name}")).map_err(|e| e.to_string())?;
        // SAFETY: only called on the engine thread; every call is protected by lua_pcall.
        unsafe {
            let mut rc = (self.loadbuffer)(self.state, code.as_ptr().cast(), code.len(), chunk.as_ptr());
            if rc == 0 {
                for a in args {
                    (self.pushlstring)(self.state, a.as_ptr().cast(), a.len());
                }
                rc = (self.pcall)(self.state, args.len() as c_int, 1, 0);
            }
            let mut len = 0;
            let p = (self.tolstring)(self.state, -1, &mut len);
            let out = if p.is_null() {
                String::new()
            } else {
                String::from_utf8_lossy(std::slice::from_raw_parts(p.cast(), len)).into_owned()
            };
            (self.settop)(self.state, 0);
            if rc == 0 { Ok(out) } else { Err(format!("{name}: {out}")) }
        }
    }

    fn boot(pob: &Path, shim: &Path) -> Result<Self, String> {
        let lua = Self::open(pob)?;
        let dir = pob.to_string_lossy().replace('\\', "/");
        std::env::set_current_dir(pob).map_err(|e| e.to_string())?; // PoB loads its files relative to it
        lua.run(
            r#"local dir = ... arg = {}
            package.path = dir .. "/lua/?.lua;" .. dir .. "/lua/?/init.lua;" .. package.path
            package.cpath = dir .. "/?.dll;" .. package.cpath
            print = function() end"#,
            "setup",
            &[&dir],
        )?;
        let def = shim.join("_SimpleGraphic.def.lua").to_string_lossy().replace('\\', "/");
        let wrapper = std::fs::read_to_string(shim.join("HeadlessWrapper.lua"))
            .map_err(|e| format!("HeadlessWrapper.lua: {e}"))?
            .replacen("#@", "--", 1)
            .replace("dofile(\"_SimpleGraphic.def.lua\")", &format!("dofile({def:?})"))
            .replace("io.read(\"*l\")", "");
        lua.run(&wrapper, "HeadlessWrapper", &[])?;
        let problem = lua.run("ConPrintf = function() end return launch and launch.promptMsg or ''", "check", &[])?;
        if !problem.is_empty() {
            return Err(format!("Path of Building did not start: {problem}"));
        }
        lua.run(include_str!("../lua/zlib_ffi.lua"), "zlib", &[])?;
        lua.run(include_str!("../lua/studio.lua"), "studio", &[])?;
        Ok(lua)
    }
}

/// A closed tab gives its memory back.
impl Drop for Lua {
    fn drop(&mut self) {
        // SAFETY: the last use of the state, on the thread that made it; the library is dropped after this.
        unsafe { (self.close)(self.state) }
    }
}

struct Call {
    name: String,
    args: Value,
    reply: oneshot::Sender<Result<Value, String>>,
}

#[derive(Clone)]
pub struct Engine(mpsc::Sender<Call>);

impl Engine {
    /// Starts the engine and waits until Path of Building is ready.
    pub fn start(pob: &Path, shim: &Path) -> Result<Self, String> {
        let (pob, shim) = (pob.to_owned(), shim.to_owned());
        let (tx, rx) = mpsc::channel::<Call>();
        let (ready_tx, ready) = mpsc::channel();
        std::thread::Builder::new()
            .name("pob".into())
            .stack_size(16 << 20)
            .spawn(move || {
                let lua = match Lua::boot(&pob, &shim) {
                    Ok(lua) => lua,
                    Err(e) => return drop(ready_tx.send(Err(e))),
                };
                let _ = ready_tx.send(Ok(()));
                for call in rx {
                    let _ = call.reply.send(Self::handle(&lua, &call.name, &call.args));
                }
            })
            .map_err(|e| e.to_string())?;
        ready.recv().map_err(|_| "the engine thread stopped".to_string())??;
        Ok(Engine(tx))
    }

    fn handle(lua: &Lua, name: &str, args: &Value) -> Result<Value, String> {
        let out = lua.run("return Studio_call(...)", "call", &[name, &args.to_string()])?;
        let mut v: Value = serde_json::from_str(&out).map_err(|e| format!("bad reply: {e}"))?;
        match v["ok"].as_bool() {
            Some(true) => Ok(v["result"].take()),
            _ => Err(v["error"].as_str().unwrap_or("unknown error").to_string()),
        }
    }

    pub async fn call(&self, name: &str, args: Value) -> Result<Value, String> {
        let (reply, rx) = oneshot::channel();
        let args = if args.is_null() { json!({}) } else { args };
        self.0.send(Call { name: name.into(), args, reply }).map_err(|_| "the engine stopped: restart studio")?;
        rx.await.map_err(|_| "the engine stopped: restart studio".to_string())?
    }
}
