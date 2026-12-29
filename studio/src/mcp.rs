//! MCP over HTTP (stateless, JSON replies): the same build the web page shows.
use crate::App;
use serde_json::{Value, json};
use std::sync::Arc;
use std::time::Instant;

const VERSIONS: [&str; 3] = ["2025-11-25", "2025-06-18", "2025-03-26"];

const HELP: &str = "The player's build, shown live on the studio web page: what you change here moves on their screen at once, and what they click there is in the next studio_state. Every number is computed by Path of Building. Plan first, apply when the player agreed; studio_undo takes a change back. The page can have several builds open, each in a tab. This chat works in one tab, the one the player looked at when it began, and stays there: studio_state names it, studio_tabs shows the others and changes to one or opens a new one. Use a new tab for another build (someone else's to compare, a second version) instead of loading over the player's.";

fn tools() -> Value {
    let ids = json!({"type": "array", "items": {"type": "integer"}});
    let texts = json!({"type": "array", "items": {"type": "string"}});
    let attribute = json!({"enum": ["str", "dex", "int"], "description": "For attribute nodes on the way (default str)"});
    let set = json!({"type": "integer", "description": "Whose points these are: 1, 2 or 3 for a weapon set, 0 or left out for the main tree. Keystones and jewel sockets are always the main tree's"});
    let tool = |name: &str, read_only: bool, description: &str, properties: Value, required: Value| {
        json!({"name": name, "description": description,
            "inputSchema": {"type": "object", "properties": properties, "required": required, "additionalProperties": false},
            "annotations": {"readOnlyHint": read_only, "destructiveHint": false, "openWorldHint": false}})
    };
    json!([
        tool("studio_state", true, "The build now on the page: class, level, points, stats, taken passives, skills, items, config. upkeep: pools (Mana, Life, EnergyShield: size, and per second cost, regen, leech and net; lasts = seconds until empty in steady use, absent when it can go on; idle = seconds until empty when nothing is hit; uses = uses from full), lacks (attributes below what gear and gems ask), weakest_hit, and warnings of PoB. Flasks, kills and energy shield recharge are not in it. Results that compare builds carry runs_out when a pool would be empty within a minute and sooner than before: always tell the player, also when DPS goes up. points.used counts as poe.ninja does: the main tree, the fullest weapon set and a free Weapon Mastery; at_level is what the character has (from: level, quests, ascendancy, free mastery, and the league's Martyr point when the build spends it: PoB does not know that one). SpiritUnreserved is that of the main skill's weapon set. attribute_choice.unset lists attribute passives with no attribute chosen: PoB counts nothing for them. empty_hands: off hands left empty beside a weapon while another weapon set holds an item that fits (same_as is its slot); in the game one item can serve several sets but a code carries it in one, so ask the player. affinities: for each affinity an item grants (Pale Sovereign's Demand), its tag, counts of worn items with a mod of that tag for each weapon set, and each bonus: active, inactive (not enough items; needs says how many) or not_counted (PoB has no number for it), for the main skill's weapon set; active_sets lists the sets it works in. gem_conflicts: Lineage supports in more skills than allowed, and supports of one category in one skill; tell the player when it is not empty. config_hints: options of studio_config that make the numbers wrong, by kind. rage_below_max: Rage is set to value, not above the maximum (max), so whatever raises the maximum gives nothing; ask whether the player keeps it full, then set 'suggest'. leeching: the build leeches but the option PoB waits for is off. armour_broken: Fully Broken Armour (ways = what breaks Armour, used_up_by = supports that use it up): the numbers are too low if the enemy's Armour is broken in play, so ask the player and tick it with studio_config.", json!({}), json!([])),
        tool("studio_load", false, "Opens a build from a Path of Building code or XML. Not from a poe.ninja link: that site does not let other programs read builds, so the player copies the code there. A code that lacks charm slots 4 to 6 still carries those charms: they are put on where the gear gives slots (charms_worn; charms_left found no slot), so tell the player. Items copied as plain text have no mod tags: they are filled in from PoB's own mod lists; untagged_lines names the lines no mod is known for, which then count for no affinity. config_hints as in studio_state, with the numbers before and after ticking: tell the player.", json!({"code": {"type": "string"}, "xml": {"type": "string"}, "name": {"type": "string"}}), json!([])),
        tool("studio_new", false, "Opens an empty build.", json!({"class": {"type": "string"}, "ascendancy": {"type": "string"}, "level": {"type": "integer"}}), json!(["class"])),
        tool("studio_find", true, "Finds passives by name, stat text or node id, nearest first. points = cost to reach.", json!({"query": {"type": "string"}}), json!(["query"])),
        tool("studio_try", true, "Computes adding and removing passives without changing the build. Nodes on the way are added too. unequipped lists gear PoB would take off.", json!({"add": ids, "remove": ids, "attribute": attribute, "weapon_set": set}), json!([])),
        tool("studio_change", false, "Takes and removes passives; the page shows it at once. Nodes on the way are added, nodes cut off are removed. A Weapon Mastery (Master at Arms) needs weapon_set, and takes the place of the one that set has; to move one to another set, give its id in remove and add. moved lists passives now in another set.", json!({"add": ids, "remove": ids, "attribute": attribute, "weapon_set": set}), json!([])),
        tool("studio_plan", false, "Looks for the best passives for a goal and shows the plan on the page; the build stays as it is. add_nodes, remove_nodes and steps give name, stats and conditions of each. conditions (also in studio_find): what PoB counts the passive under. on = counted now; sure = the gear worn holds it, or something in the build can bring it about (way names it; it says nothing about how often); on without sure = it counts only because the config says so: name such passives (uncertain) to the player and ask, or plan again with only_sure. left_out lists the nearest passives only_sure left out. Keeps EHP, Life + ES, resistances, Spirit and attribute requirements ('worse' lists what it could not keep). A search: good, not proven best.", json!({"goal": {"enum": ["dps", "ehp", "balanced"]}, "points": {"type": "integer", "description": "New points to spend"}, "respec": {"type": "integer", "description": "Taken points it may move, up to 40"}, "seconds": {"type": "integer", "description": "Search time, default 10, up to 60: longer finds more"}, "attribute": attribute, "weapon_set": set, "only_sure": {"type": "boolean", "description": "Take no passive that counts only through an unsure condition"}}), json!(["goal"])),
        tool("studio_attribute", false, "Changes which attribute taken attribute passives give (studio_state attributes and attribute_choice).", json!({"nodes": ids, "attribute": {"enum": ["str", "dex", "int"]}}), json!(["nodes", "attribute"])),
        tool("studio_numbers", true, "Every number of the panel at the left of Path of Building for the main skill, as PoB shows it: regeneration, leech, costs, maximum hits, evade, deflect, movement speed, minions. For the few that decide a build read upkeep of studio_state first.", json!({}), json!([])),
        tool("studio_summary", true, "Every skill with each weapon set it is used with, and EHP, Life, block, resistances and attributes of every weapon set, in one call. Changes nothing, on the page either.", json!({}), json!([])),
        tool("studio_quests", false, "The permanent rewards of quests (Life, Spirit, resistances...): free passives beside the tree that cost no point. quest_rewards in studio_state counts them: with taken 0 and missing above 0 the build reads lower than the character. Without set it only reads: every reward with its text, where it comes from and the level of that area; one with options is a choice. Which quests are done only the player knows: ask, never tick them unasked. set: {id: true or false, or the effect of an option} changes them, as one undo step.", json!({"set": {"type": "object", "description": "Reward id to true, false, or the effect of the option chosen"}}), json!([])),
        tool("studio_config", false, "What the numbers assume: boss type, Rage, Surrounded, Fully Broken Armour, Killed Recently and the rest of PoB's config. Without set it only reads: config is what is set, options what can be (query finds others by name). set: {id: value} changes options, as one undo step.", json!({"query": {"type": "string"}, "set": {"type": "object", "description": "Option id to value: true or false, a number, or one of its choices"}}), json!([])),
        tool("studio_compare", true, "This build against another PoB code or XML: passives to refund and take, with name, id and weapon set; gems (supports to add and remove, enabled, switched, level and quality), items, config and the numbers that differ. skills has every skill with every weapon set, weapon_sets every set, each stat as now and other: DPS, EHP and whatever differs. The open build stays as it is.", json!({"code": {"type": "string"}, "xml": {"type": "string"}, "name": {"type": "string"}}), json!([])),
        tool("studio_apply_plan", false, "Applies the plan now shown on the page.", json!({}), json!([])),
        tool("studio_main_skill", false, "Chooses the skill group whose damage is computed (1-based, order of studio_state skills). Not an edit: it adds no undo step. For a minion skill CombinedDPS everywhere is that of one minion (plus the player's own hits with the skill); 'minion' of studio_state has count, total (all of them hitting at once), Life and its skills, minion_skill picks the one measured. More minions than now is a gain no ranking shows. minion.unknown: PoB has no numbers for it: say so. For the Squire of a Knight read 'squire' of studio_state: his level, attributes, gear, sockets and what he lacks (a weapon for a skill, level, attributes). His slots are 'Squire Weapon 1', 'Squire Weapon 2', 'Squire Helmet', 'Squire Body Armour', 'Squire Gloves' and 'Squire Boots' in every item tool, which then measure his DPS and his EHP ('Squire' alone: every slot of his that the item fits). squire.skills has the damage of each of his skills while his group is the main one; the strongest counts unless minion_skill chose another. Imported codes hold his gems but never his gear: ask the player for it; his skills (Melee Attacks, Warcries, Marks) and their supports go into his group with studio_gem. His numbers are an estimate made here with PoB's minion engine: always say that.", json!({"group": {"type": "integer"}, "minion_skill": {"type": "integer", "description": "1-based, order of minion.skills"}}), json!(["group"])),
        tool("studio_suggest_gems", true, "Every support that fits a skill group, ranked for that skill, and what each support now in it is worth. mode boss ranks by DPS; farm by DPS times area and enemies reached (value = % better in that mode). met and unmet are the DPS with the gem's own conditions all true and all false (conditions names them); for current ones, the DPS the gem adds. counted false: PoB gives it no number, which is not the same as no use. weapon_sets: attributes or Spirit a set would then lack. A support that uses up what it needs (Exploit Weakness) gives its bonus to the first of the skill's hits only: expected is the DPS over all hits, by which value and the order go, dps is PoB's own number; used_up lists supports that look good in PoB but lose this way. Read warnings: needs (on = met in the config now), consumes, conflict, not_counted, usage_condition (the skill can only be used in some moments, PoB counts it all the time). blocked: supports that fit but may not be socketed, never to be recommended as they are: lineage_used (a Lineage support goes into one skill, more with an item like Solus Ipse; used_in says where; move has the DPS of both skills if it changed places, total = the sum) and same_category (one skill takes one of a category; index = the gem it could replace). groups instead of group looks at several skills in one call and offers no Lineage support to two of them: use it when advising on more than one skill.", json!({"group": {"type": "integer"}, "groups": {"type": "array", "items": {"type": "integer"}}, "replace": {"type": "integer", "description": "Index of the support to replace; without it, one is added"}, "mode": {"enum": ["boss", "farm"]}}), json!([])),
        tool("studio_try_gem", true, "One gem change without making it: add a support (index: in place of that gem), or index with a new level or quality. Average hit, burst, area, mana, EHP and the rest of that skill before and after. expected: DPS over all hits when a support uses up what it needs (see studio_suggest_gems). allowed false: the game does not let the player socket it there, blocked says why; the numbers are only what it would do.", json!({"group": {"type": "integer"}, "index": {"type": "integer"}, "add": {"type": "string"}, "level": {"type": "integer"}, "quality": {"type": "integer"}}), json!([])),
        tool("studio_gem_upgrades", true, "What one more level and 20% quality would do for each gem of a skill group, best first.", json!({"group": {"type": "integer"}}), json!([])),
        tool("studio_gem", false, "One change to a skill group: add a support by name (with index: in place of that gem), remove the gem at index (the only skill gem of a group takes the group with it), or set its level, quality or enabled (enabled without index: the whole group), or count: how many of a persistent minion are out, each reserving Spirit. A Lineage support used up in another skill, or a second support of one category in a skill, is refused. A skill that an item grants stays, its supports can be changed. Without group: add is a new skill.", json!({"group": {"type": "integer"}, "index": {"type": "integer"}, "add": {"type": "string"}, "remove": {"type": "boolean"}, "level": {"type": "integer"}, "quality": {"type": "integer"}, "enabled": {"type": "boolean"}, "count": {"type": "integer"}, "weapon_set": {"type": "integer", "description": "The weapon set this group is used with: 1, 2, 3, or 0 for all"}, "main": {"type": "boolean", "description": "Make the new skill the main one"}}), json!([])),
        tool("studio_try_item", true, "Computes an item in every slot it fits: text copied in game, or the name of a unique. affinity_lost names affinity bonuses that would stop working, with the weapon set, the items left and how many they need: tell the player. needs_config: what the item gives that PoB counts by a config option (id), not by the item, such as Onslaught: on false = no number shows it, after has the numbers with the item and the option ticked (also = another option that makes PoB count it); on true = it counts with or without the item. Never say that such an item does nothing. rage_lost: the item it replaces brings Rage, which no number shows (others = what else brings it). timeless = true: these numbers leave out what the jewel does to passives, use studio_try_timeless.", json!({"text": {"type": "string"}, "unique": {"type": "string"}, "slot": {"type": "string"}}), json!([])),
        tool("studio_equip_item", false, "Equips an item from its text, or a unique by name (middle rolls); without slot, in an empty ring, charm, flask or jewel slot if there is one, else the first that fits. 'equipped' is the slot used; affinity_lost and needs_config as in studio_try_item; untagged_lines as in studio_load. same_as: another slot whose item goes into 'slot' as well, for one shield used by several weapon sets (see empty_hands of studio_state).", json!({"text": {"type": "string"}, "unique": {"type": "string"}, "slot": {"type": "string"}, "same_as": {"type": "string"}}), json!([])),
        tool("studio_remove_item", false, "Takes the item out of a slot.", json!({"slot": {"type": "string"}}), json!(["slot"])),
        tool("studio_copy_flasks", false, "Puts the flasks and charms of another build (name of a saved one, code or xml) into the empty flask and charm slots of this one.", json!({"name": {"type": "string"}, "code": {"type": "string"}, "xml": {"type": "string"}}), json!([])),
        tool("studio_uniques", true, "Unique items that fit a slot, ranked by what each does to this build in PoB. A row with 'worse' breaks a defence or requirement. level = level needed. For a Charm slot also the plain charms (equip them by their 'text'); 'grants' is what a charm gives through an item like Pragmatism, counted=false where PoB has no number for it, already=true when another slot has that charm: a second one adds nothing. For a Prospero's Coin slot (Assassin with Prospero's Blade; no unique coins exist) the best pairs of one prefix and one suffix at middle rolls: equip by 'text', a target and not a coin known to exist; query finds coins with a mod; not_counted = mods PoB has no number for, not worthless ones. assumes (Morior Invictus): the row is computed with these runes and the mods of its random pool that suit the build best; say so, one with other mods is worth less. Equip it by its 'text'.", json!({"slot": {"type": "string"}, "query": {"type": "string", "description": "Name or stat text"}, "goal": {"enum": ["dps", "ehp"]}}), json!(["slot"])),
        tool("studio_affinity", true, "Pale Sovereign's Demand with the gear worn. Without reach: 'affinities' has all 97, each measured alone in that jewel socket ('empty' = the jewel without any), with items = equipped items that count for the main skill's weapon set and next = its next bonus; 'best' is the best Lesser + Moderate + Greater found, measured together, 'safe' = the best that breaks no defence (recommend this one unless the player accepts what 'worse' of best names); 'worn' has the affinities worn and what each bonus not reached would give once enough items count (dps, ehp). not_counted / counted=false: bonuses PoB has no number for, so do not call them worthless. With reach (name of a worn affinity) and items (how many to reach; default the next bonus): 'changes' = a mod to put on an item ('remove' = what goes for it) or a unique to wear, each measured on the build with what it breaks (worse) and the affinity bonuses it stops (lost); 'together' = when several items are missing. Only implicit and explicit mods count, never runes or enchants. These are items to look for, not known to exist, and no price is known. skills, by_skill, rage_lost and config_hints as in studio_time_lost.", json!({"goal": {"enum": ["dps", "ehp"]}, "skills": {"type": "array", "items": {"type": "integer"}, "description": "Skill groups to rank by, each counting the same; default the main skill"}, "slot": {"type": "string", "description": "Jewel socket, when no such jewel is worn"}, "reach": {"type": "string"}, "items": {"type": "integer"}, "detail": {"type": "boolean", "description": "Every bonus line of all 97"}}), json!([])),
        tool("studio_time_lost", true, "Time-Lost jewels (Ruby, Emerald, Sapphire, Diamond), so that nobody has to buy them blind. 'sockets': the passives the main skill's weapon set has in the circle of each jewel socket taken (small = without attribute passives), for the Small, Medium and Large radius; shared = passives another Time-Lost jewel worn has in its circle too: PoB gives those the lines of one jewel only. 'arrange': a better place for the jewels already worn, missing when they are best where they are; do it with studio_move_jewels. 'targets': for each socket the best jewel found of each base, middle rolls, measured whole; 'text' goes to studio_equip_item to try it. 'mods': what one passive gives with each mod (dps_each, ehp_each): times the passives in the circle, to judge a jewel by eye. 'nearby': jewel sockets not taken, points = passives to get there. With text (a jewel copied in game): 'rated' = its numbers in every socket, of_best = how much of the best target's gain it has in percent, and what each line adds. Targets are items to look for, not known to exist, and no price is known. A mod PoB gives nothing for is not worthless. 'skills' = every skill with supports and its DPS now (ranked = the results are ordered by it), by_skill = the DPS of each with that jewel: tell the player when one gains and another loses. With several skills to rank by, dps is the geometric mean of theirs. rage_lost: the jewel it replaces brings Rage (others = what else does): PoB takes Rage from the config, so no number shows the loss; always tell the player. config_hints as in studio_state: while Rage is not above the maximum there, +1 to Maximum Rage seems to give nothing.", json!({"goal": {"enum": ["dps", "ehp"]}, "skills": {"type": "array", "items": {"type": "integer"}, "description": "Skill groups to rank by, each counting the same; default the main skill"}, "text": {"type": "string"}}), json!([])),
        tool("studio_timeless", true, "Undying Hate and Heroic Tragedy before buying. Nobody can compute what the number on such a jewel gives: the game asks its server, and the PoE1 formula is wrong here. Never claim to know it. For each jewel socket and jewel: 'notables' that would be replaced, 'without' = the numbers with the jewel and none of them, 'best' = replacements worth the most (gain in percent each, chance = how often one comes up), low, middle and high = the worst tenth, the middle and the best tenth of jewels drawn by chance, 'chance' = percent of them better than the build now. An estimate: gains are multiplied. leaders: only when a Keystone is in the circle; it depends on the leader named on the jewel. small = small passives in the circle, which Undying Hate turns into Tribute. 'pools' = all that can come up. skills, rage_lost and config_hints as in studio_time_lost.", json!({"goal": {"enum": ["dps", "ehp"]}, "skills": {"type": "array", "items": {"type": "integer"}, "description": "Skill groups to rank by, each counting the same; default the main skill"}}), json!([])),
        tool("studio_try_timeless", true, "Measures an Undying Hate or Heroic Tragedy as seen in game: its text (or none for the one worn in the slot) and what the notables in its circle became, as the player reads them in game. notables without 'becomes' are unknown and still counted as they were: ask for them.", json!({"slot": {"type": "string"}, "text": {"type": "string"}, "seen": {"type": "array", "description": "What notables became, by name", "items": {"type": "object", "properties": {"node": {"type": "integer"}, "notable": {"type": "string"}}, "required": ["node", "notable"]}}}), json!(["slot"])),
        tool("studio_equip_timeless", false, "Puts such a jewel in the socket with what its notables became, or adds names to the one worn there; an empty name takes one back. studio_state timeless shows it. Only this studio knows the names: another PoB opens the same code with the notables unchanged.", json!({"slot": {"type": "string"}, "text": {"type": "string"}, "seen": {"type": "array", "description": "What notables became, by name", "items": {"type": "object", "properties": {"node": {"type": "integer"}, "notable": {"type": "string"}}, "required": ["node", "notable"]}}}), json!(["slot"])),
        tool("studio_spectrum", true, "Grand Spectrum, up to three: each gives its bonus once per Grand Spectrum worn, so three alike give nine times one. 'sets' has all 19 mixes of Ruby (Life), Emerald (Spirit) and Sapphire (all Elemental Resistances), each measured whole in the jewel sockets where it costs least, those that break no defence first: gives = the bonus of each kind in total, replaces = the jewels that go, dps, ehp, life, spirit (spirit_left = not reserved) and resistances. They give no damage by themselves; more Spirit is worth something only when the player has a use for it, so ask. by_skill, rage_lost (a list), affinity_lost and config_hints as in studio_time_lost.", json!({"goal": {"enum": ["dps", "ehp"]}, "skills": {"type": "array", "items": {"type": "integer"}, "description": "Skill groups to rank by, each counting the same; default the main skill"}}), json!([])),
        tool("studio_equip_spectrum", false, "Wears the 'jewels' of a set of studio_spectrum, in one undo step; any other Grand Spectrum worn is taken off.", json!({"jewels": {"type": "array", "items": {"type": "object", "properties": {"slot": {"type": "string"}, "base": {"type": "string"}}, "required": ["slot", "base"]}}}), json!(["jewels"])),
        tool("studio_move_jewels", false, "Moves jewels between the jewel sockets of the tree, all at once: each into 'slot' from the socket 'from'. To exchange two, name both ways. 'arrange.moves' of studio_time_lost fits as it is.", json!({"moves": {"type": "array", "items": {"type": "object", "properties": {"slot": {"type": "string"}, "from": {"type": "string"}, "name": {"type": "string"}}, "required": ["slot", "from"]}}}), json!(["moves"])),
        tool("studio_item_set", false, "Sets of gear in one build, to compare them: open one (id), copy the open one into a new set (copy), rename (name, with id), or delete one (remove).", json!({"id": {"type": "integer"}, "copy": {"type": "boolean"}, "name": {"type": "string"}, "remove": {"type": "integer"}}), json!([])),
        tool("studio_weapon_set", false, "Holds weapon set 1 or 2 (3 with a passive that grants it). A skill its weapons cannot use stays on the other set: see skill_weapon_set.", json!({"set": {"type": "integer"}}), json!(["set"])),
        tool("studio_edit_item", true, "Makes or changes an item without touching the build, and computes it in 'slot'. Start from the item in slot, or text, unique, or base (new item). Each list replaces the whole list. Returns 'text': pass it back to change more, and to studio_equip_item to put it on. Mods an item was made with here are chosen by id (studio_item_options); a copied item's mods line by line.", json!({"slot": {"type": "string"}, "text": {"type": "string"}, "unique": {"type": "string"}, "base": {"type": "string"}, "rarity": {"enum": ["NORMAL", "MAGIC", "RARE"]}, "title": {"type": "string"}, "quality": {"type": "integer"}, "mods": texts, "rolls": {"type": "array", "items": {"type": "integer"}, "description": "0 to 100 for each of mods, or for each roll of a unique"}, "choices": {"type": "array", "items": {"type": "integer"}, "description": "For a unique with random mods of a pool: an option id for every entry of the 'choices' it returned"}, "sockets": {"type": "integer"}, "runes": texts, "corrupted": {"type": "boolean"}, "corruptions": texts, "keep_lines": ids, "add_mods": texts}), json!([])),
        tool("studio_item_options", true, "What can go in one place of an item (prefix, suffix, rune, corruption, or mod for a copied item), ranked by what it does to this build. Whether an item with these mods can be found or afforded is not known.", json!({"slot": {"type": "string"}, "kind": {"enum": ["prefix", "suffix", "mod", "rune", "corruption"]}, "index": {"type": "integer", "description": "Which prefix, suffix, socket or corruption, from 1"}, "text": {"type": "string", "description": "The draft; without it, the item in slot"}, "goal": {"enum": ["dps", "ehp"]}}), json!(["slot", "kind"])),
        tool("studio_level", false, "Sets the character's level.", json!({"level": {"type": "integer"}}), json!(["level"])),
        tool("studio_save", false, "Saves the build in builds/ under a new name, which the open build then has; never overwrites: a name already used gets a number.", json!({"name": {"type": "string"}}), json!(["name"])),
        tool("studio_try_convert_tree", true, "For a build on an old passive tree (studio_state tree is not latest_tree): what converting it to the newest tree would keep, lose and change, and the numbers before and after. The build stays as it is.", json!({}), json!([])),
        tool("studio_convert_tree", false, "Converts the build's passive tree to the newest one. Passives that are gone or cut off are lost and their points come free. The old tree stays in the build's tree list; studio_undo takes it back.", json!({}), json!([])),
        tool("studio_tabs", false, "The builds open on the page, each in its own tab: id, name, the chats at work in each, and yours, the tab of this chat, where all other tools work. use: this chat goes to another tab. open: a new tab with an empty build for this chat (copy: with a copy of the build in its present tab), up to 4 in all; the page goes on showing the player's own. Another chat may work in a tab that names one: do not change its build.", json!({"use": {"type": "integer"}, "open": {"type": "boolean"}, "copy": {"type": "boolean"}}), json!([])),
        tool("studio_line_up", true, "Several builds side by side with the open one (first row), for 'which is best': class, level, main skill, its numbers (stats), the strongest skill (best), points, quest_rewards. builds: up to 8, each one of {saved: name of a saved build}, {tab: id}, {code, name}, {xml, name}, {pob: name in the player's PoB}. config: 'same' (default) puts all under the assumptions of the open build, 'enemy' only the enemy, 'own' leaves each its own; config_changed says what that changed. With 'same', say that Rage, charges and the like count for builds that may not have them; a different level or missing quest_rewards also explains a gap. The open build stays as it is. For what differs between two, studio_compare.", json!({"builds": {"type": "array", "items": {"type": "object"}}, "config": {"enum": ["same", "enemy", "own"]}}), json!(["builds"])),
        tool("studio_undo", false, "Takes back the last change.", json!({}), json!([])),
        tool("studio_export", true, "The Path of Building code of the build.", json!({}), json!([])),
    ])
}

/// Tools that leave the build as it is; a plan only waits on the page.
fn reads(name: &str, args: &Value) -> bool {
    (name == "studio_config" || name == "studio_quests") && args.get("set").is_none() || name == "studio_tabs" && args["open"] != true || name == "studio_plan" || name == "studio_save" || tools().as_array().is_some_and(|t| t.iter().any(|t| t["name"] == name && t["annotations"]["readOnlyHint"] == true))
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
            Some("object") => v.is_object(),
            Some("array") => v.as_array().is_some_and(|a| a.iter().all(|x| match want["items"]["type"].as_str() {
                Some("string") => x.is_string(),
                Some("object") => want["items"]["required"].as_array().into_iter().flatten().all(|k| {
                    let k = k.as_str().unwrap_or("");
                    if want["items"]["properties"][k]["type"] == "integer" { x[k].is_i64() } else { x[k].is_string() }
                }),
                _ => x.is_i64(),
            })),
            _ if want["enum"].is_array() => want["enum"].as_array().is_some_and(|e| e.contains(v)),
            _ => return Err(format!("There is no argument {key}")),
        };
        if !fits {
            let kind = match want["type"].as_str() {
                Some("array") => format!("a list of {}", match want["items"]["type"].as_str() {
                    Some("string") => "texts".to_string(),
                    Some("object") => format!("objects with {}", want["items"]["required"]),
                    _ => "whole numbers".to_string(),
                }),
                Some("integer") => "a whole number".into(),
                Some(t) => format!("a {t}"),
                None => format!("one of {}", want["enum"]),
            };
            return Err(format!("{key} must be {kind}"));
        }
    }
    Ok(())
}

async fn tabs(app: &Arc<App>, session: &str, args: &Value) -> Result<Value, String> {
    let args = if args.is_null() { &json!({}) } else { args };
    check("tabs", args)?;
    if args["open"] == true {
        let from = if args["copy"] == true { app.tabs.for_chat(session)? } else { app.tabs.get(None).ok_or("No tab is open")? };
        let new = app.call(&from, "open_tab", json!({"copy": args["copy"]})).await?;
        app.tabs.move_chat(session, new["id"].as_u64().unwrap_or(0))?;
    } else if let Some(id) = args["use"].as_u64() {
        app.tabs.move_chat(session, id)?;
    }
    // A chat whose tab was closed still gets the list
    let yours = app.tabs.for_chat(session).map(|t| t.id).ok();
    Ok(json!({"yours": yours, "tabs": app.tab_list()}))
}

/// Answers one JSON-RPC message; None for notifications.
/// `session` tells one chat from another.
pub async fn handle(app: &Arc<App>, msg: Value, session: &str) -> Option<Value> {
    let id = msg.get("id")?.clone();
    let params = &msg["params"];
    let result = match msg["method"].as_str().unwrap_or("") {
        "initialize" => {
            app.agents.connected(session);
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
                Some(_) if known && !app.agents.may(reads(name, &params["arguments"])) => Err("The player has turned off changes by agents on the studio page (เชื่อมต่อ AI). Reading and planning still work.".into()),
                Some("tabs") if known => tabs(app, session, &params["arguments"]).await,
                Some(f) if known => match app.tabs.for_chat(session) {
                    Ok(tab) => app.call(&tab, f, params["arguments"].clone()).await.map(|mut v| {
                        if f == "state" {
                            v["tab"] = json!({"id": tab.id, "name": tab.name(), "open": app.tab_list().as_array().map_or(1, Vec::len)});
                        }
                        v
                    }),
                    Err(e) => Err(e),
                },
                _ => Err(format!("Unknown tool {name}")),
            };
            app.agents.note(session, name, started.elapsed(), out.as_ref().err());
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
