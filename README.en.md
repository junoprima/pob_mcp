# PoE2 Studio

[ภาษาไทย](README.md) | **English**

A web page on your own computer for planning Path of Exile 2 builds. Every number is computed by the real Path of Building (PoB) engine. Change the build by clicking, or ask Claude / Codex in a chat: the result shows on the same page at once.

The page and the installer are in Thai. This guide gives each Thai button with its meaning. Skill, passive and item names are in English.

![The passive tree with a route the planner found](docs/studio.jpg)

- **Passives:** take or refund nodes with a click, or let the planner find the best ones
- **Gems:** change skills, and see what a support does before you add it
- **Items:** item sets 1/2/3, weapon sets I/II, a search for uniques, and a bench to make or change items
- **AI:** connects to Claude Code, Codex and other programs that support MCP

## Install (64-bit Windows)

1. Install [Path of Building Community (PoE2)](https://github.com/PathOfBuildingCommunity/PathOfBuilding-PoE2/releases/latest) if you do not have it.
2. Download `PoE2-Studio-…-windows-x64.zip` from [Releases](https://github.com/junoprima/pob_mcp/releases/latest) and extract the whole zip into a folder you will keep.
3. Double-click **`Install.cmd`**. It finds PoB, copies the game data (about 460 MB), sets up Claude Code / Codex for this folder, makes a desktop icon and opens the page.

Next time, open the **PoE2 Studio** icon. The black window is the program itself: close it when you are done.

- Windows may say "Windows protected your PC", because the files are not digitally signed. If you downloaded them from the Releases page above, choose **More info → Run anyway**.
- Rust and Git are not needed. [Node.js](https://nodejs.org) 20 or newer is needed only for the `pob` and `poe2db` tools and the report pages. You can install it later and open `Install.cmd` again.
- If you move the folder, open `Install.cmd` again. To update, close the program, extract the new zip over the old folder and open `Install.cmd`. Saved builds are kept.

## Install from source (developers)

You need:

| Program | Used for |
|---|---|
| [Git](https://git-scm.com/downloads) | downloading the project |
| [Path of Building Community (PoE2)](https://github.com/PathOfBuildingCommunity/PathOfBuilding-PoE2/releases) | the engine and the game data |
| [Node.js](https://nodejs.org) 20 or newer | `npm` and the MCP servers |
| [Rust](https://rustup.rs) | compiling the studio |
| [Visual Studio Build Tools](https://visualstudio.microsoft.com/visual-cpp-build-tools/) with "Desktop development with C++" | needed by Rust on Windows |

```powershell
git clone https://github.com/junoprima/pob_mcp.git
cd pob_mcp
npm ci --ignore-scripts
npm run studio
```

The first start copies PoB into `pob2/` and compiles, so it takes longer. Open **http://127.0.0.1:7788** when the line `Studio: http://127.0.0.1:7788` appears. Stop it with `Ctrl+C`.

PoB is normally found by itself. If it is not, or you have more than one, name the folder that holds `Launch.lua`:

```powershell
$env:POB_SOURCE = 'C:\path\to\Path of Building Community (PoE2)'
setx POB_SOURCE $env:POB_SOURCE
```

## How to use it

### 1. Open a build

Press **เปิดบิลด์** (Open build) and paste a code from PoB (Import/Export Build → Generate → Copy), or choose a class to start with an empty build.

Only a poe.ninja link? Open it in your browser, press Copy at its Path of Building code and paste the code (that site does not let other programs read builds from a link). If a build has no flasks or charms on, **ดึงมาใส่** (Bring them in) in the **ของ** (Items) tab takes them from a build you saved.

<img src="docs/open.jpg" width="560" alt="The open build window">

### 2. Change passives

- Click a node to take or refund it. Drag to move the tree, use the mouse wheel to zoom.
- `/` searches, `F` shows the whole build, `Ctrl+Z` undoes.
- On a touch screen, tap a node to read it first, then press **อัป** (take) or **ถอด** (refund) in its box.
- Keyboard only: search and press `Enter` to go from node to node, then `Tab` to reach the button. Or focus the tree, move with the arrow keys and press `Enter`.
- The planner: in the **ผัง** (Tree) tab choose a goal and a number of points, then press **หาแผน** (Find a plan). The light blue route is the suggestion. Check the numbers, then press **ใช้แผนนี้** (Use this plan).
- Weapon set passives have the game's colours: set 1 red, set 2 green, set 3 blue-violet. Press a set's name (**เซ็ต 1/2/3**) under the search box to highlight it. Passives you take after that go to that set.
- Attribute passives show S, D or I for what was chosen. `?` means the build code does not say, and PoB counts nothing for it: right-click the node to choose.
- The line **คิดที่ …** (Computed with …) says what the numbers assume, such as the boss type and Rage. Press it to change them.

In the **เจม** (Gems) tab, **หาซัพพอร์ต** (Find supports) ranks supports for a boss (**บอส**) or for farming (**ฟาร์ม**), with the gain when their conditions are met and when they are not, and with warnings. Press a name to compare old and new. **คุ้มไหม** (Worth it?) shows what each support gives, and which level or quality is worth raising.

### 3. Items

In the **ของ** (Items) tab, click a slot to see it, search uniques or change the item. For an item from the game (English client), press `Ctrl+C` on it and paste it into the box below.

<img src="docs/items.jpg" width="340" alt="The items tab">

Press **ปรับแต่งชิ้นนี้** (Change this item) or **+ สร้างไอเทมเอง** (Make an item) to choose prefixes, suffixes, tiers, rolls, sockets, runes, quality and corruption.

![The item bench](docs/craft.jpg)

Every option shows how much DPS and EHP it changes. The build changes only when you press **ใส่ช่อง…** (Put in slot…).

![Choosing a rune, with its effect on DPS and EHP](docs/options.jpg)

### 4. Let an AI help

Keep the studio open and press **เชื่อมต่อ AI** (Connect AI). That window has the commands to copy, a switch that stops the AI from changing the build, and a list of what it did.

```powershell
claude mcp add --scope user --transport http studio http://127.0.0.1:7788/mcp
```

Start a new chat and try: "Look at the build in studio and tell me which weakness to fix first."

<img src="docs/ai.jpg" width="560" alt="The connect AI window">

### 5. Save, or send it back to PoB

**เซฟ** (Save) writes to `builds/` and never replaces an earlier build. **คัดลอกโค้ด PoB** (Copy PoB code) gives a code to paste into PoB.

## When the game gets a patch

The tree, items, mods, runes and gems all come from PoB:

1. Wait for a PoB version that supports the patch, and update PoB.
2. Close the studio and any AI chat connected to it, then open the studio again. It copies the new data by itself.

The version in use is shown under the build's name. A build on an old tree gets a red button, **แปลงเป็น …** (Convert to …). It shows which nodes are lost or changed, and the new numbers, before you confirm. You can undo it.

<img src="docs/convert.jpg" width="560" alt="The window that converts an old tree">

## Let an agent analyse the whole build (optional)

Besides `studio`, the project has two more MCP servers: `pob` (deeper analysis) and `poe2db` (Thai and English game text).

1. After `Install.cmd` there is nothing to set. From source, replace `D:/Coding/pob_mcp` with your own folder everywhere in `.mcp.json` (Claude) and `.codex/config.toml` (Codex).
2. Open `claude` or `codex` in this folder. In Claude, type `/mcp` and approve the servers. In Codex, trust the folder.
3. Send a PoB code or a pobb.in link with your goal. Shortcuts in Claude: `/audit` checks the whole build, `/tune` tunes passives, `/compare` compares two builds.

The agent's instructions tell it to answer in Thai. To change that, edit the first lines of `AGENTS.md`.

`/audit` and `/tune` also write a report page to `reports/`. The **รายงาน** (Reports) button lists them.

![An example report](docs/report.jpg)

## Problems

| What you see | What to do |
|---|---|
| `pob2 is missing` | Open `Install.cmd` (or `npm run studio` from source) |
| `No Path of Building (PoE2) in …` | Point `POB_SOURCE` at the PoE2 version of PoB, not the PoE1 one, and open a new PowerShell |
| `npm.ps1 cannot be loaded because running scripts is disabled` | Type `npm.cmd` instead of `npm` |
| `linker link.exe not found` | Install Visual Studio Build Tools with C++ |
| Port 7788 is in use | From source: `$env:STUDIO_PORT = '7799'; npm run studio`, and change the port in the MCP settings too |
| The AI does not see the studio | Open the studio first, then start a new chat |
| `The PoB copy was not refreshed` | Close the studio and every AI chat, then start again |

## Limits

- The numbers depend on what PoB supports. A mod PoB does not compute has no effect.
- An item you make is a target. PoB does not know whether it exists or what it costs.
- Anoints and Essence/Desecrated mods are not supported yet.

## Data and privacy

The studio answers only to your own computer (`127.0.0.1`) and never writes to your PoB. Item pictures are loaded from poe2db.tw once and kept in `.data/`; only the name of the unique, base or gem is sent. If you connect an AI, the build data it reads goes to that AI's provider.

## For developers

| Where | What |
|---|---|
| `studio/` | the Rust program: PoB's engine, the page and the MCP server |
| `poe2db/` | MCP server that looks up poe2db, with a 7-day cache in `.data/` |
| `vendor/pob-verdict/` | [Swih/pob-verdict](https://github.com/Swih/pob-verdict) 0.42.0, code unchanged |
| `report/` | makes the report pages |
| `scripts/setup.ps1` | the installer that `Install.cmd` runs |
| `scripts/sync-pob.ps1` | copies PoB to `pob2/` |
| `AGENTS.md` | the agent's instructions |

Make the zip: `npm run release`, which writes to `dist/`. Test: `npm test`, `npm run test:studio` (needs `pob2/`) and `cargo test --manifest-path studio/Cargo.toml`.

## Credits

Computed by [Path of Building Community](https://github.com/PathOfBuildingCommunity/PathOfBuilding-PoE2) (MIT). `studio/pob-shim/` and `studio/lua/zlib_ffi.lua` come from PoB and pob-verdict (MIT). Item data and pictures come from [poe2db](https://poe2db.tw). Game art and names belong to Grinding Gear Games. This project is not affiliated with Grinding Gear Games.
