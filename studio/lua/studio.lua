-- Our bridge into Path of Building. Studio_call(name, json) is the only entry; it returns JSON and never throws.
-- Every number comes from PoB's own calculation.
local json = require("dkjson")
local M, undo, mainOf = {}, {}, {}
local name

local STATS = { "CombinedDPS", "TotalEHP", "Life", "EnergyShield", "Mana", "Spirit", "SpiritUnreserved", "FireResist", "ColdResist",
	"LightningResist", "ChaosResist", "Armour", "Evasion", "BlockChance", "CritChance", "Speed", "AverageHit", "AverageBurstDamage",
	"AreaOfEffectRadiusMetres", "Duration", "HitRate", "ManaCost", "Str", "Dex", "Int", "ReqStr", "ReqDex", "ReqInt" }
local ATTR = { str = 1, dex = 2, int = 3 }

local function fail(msg) error(msg, 0) end
local function num(v) if type(v) == "number" and v == v and math.abs(v) < math.huge then return math.floor(v * 100 + 0.5) / 100 end end
-- Skills usable with every weapon set are on the set of the main skill, as they are in game when it is used. PoB puts them
-- on the set now held, so the Spirit they reserve would be missing from the numbers of a main skill of another set.
-- askedSet: a set to compute whatever the main skill's is
local askedSet
do
	local class = common.classes.SkillsTab
	local first = class.GetSocketGroupWeaponSet
	function class:GetSocketGroupWeaponSet(g)
		local set = askedSet or first(self, self.socketGroupList[self.build.mainSocketGroup])
		if not g or g["set" .. set] ~= false then return set end
		return first(self, g)
	end
end
local function clean(s) return (tostring(s or ""):gsub("%^x%x%x%x%x%x%x", ""):gsub("%^%d", "")) end
local function array(t) return setmetatable(t, { __jsontype = "array" }) end
-- The Squire of the Knight. PoB has his gem but not him, so he is made here of what PoB's minion engine takes: his gear is an
-- item set of his own, his skills are the gems in the group of Summon Squire. His base values are those of poe2db.tw/us/Squire
local squire = { id = "SquireCompanionPlayer", title = "Squire (PoE2 Studio)", slots = { "Weapon 1", "Weapon 2", "Helmet", "Body Armour", "Gloves", "Boots" }, uses = {} }
do
	local ATTRIBUTES = { "Str", "Dex", "Int" }
	for _, k in ipairs(squire.slots) do squire.uses[k] = true end
	data.minions.StudioSquire = { name = "Squire", monsterTags = {}, life = 0.1, fireResist = 0, coldResist = 0, lightningResist = 0, chaosResist = 0, damage = 0.45, damageSpread = 0.2, attackTime = 1, attackRange = 6, accuracy = 1, critChance = 5, skillList = {}, modList = {} }
	local his = data.skills[squire.id]
	if his then his.minionList, his.minionHasItemSet, his.minionUses = { "StudioSquire" }, true, squire.uses end
	local function effect(gem) return gem.gemData and gem.gemData.grantedEffect or gem.grantedEffect or {} end
	function squire.group(b)
		for i, g in ipairs((b or build).skillsTab.socketGroupList) do for _, gem in ipairs(g.gemList) do if effect(gem).id == squire.id then return g, i end end end
	end
	-- Kept out of the list of sets, so that it is not one of the player's
	function squire.set(tab)
		tab = tab or build.itemsTab
		for _, set in pairs(tab.itemSets) do if set.title == squire.title then return set end end
		return tab:CreateItemSet(nil, squire.title)
	end
	function squire.item(slot, tab)
		tab = tab or build.itemsTab
		return tab.items[squire.set(tab)[slot].selItemId]
	end
	function squire.put(slot, id)
		local tab, set = build.itemsTab, squire.set()
		set[slot].selItemId = id
		local other = squire.item("Weapon 2")
		if other and not tab:IsItemValidForSlot(other, "Squire Weapon 2") then set["Weapon 2"].selItemId = 0 end
	end
	function squire.slot(name)
		local slot = tostring(name):match("^Squire (.+)$")
		if not slot or not squire.uses[slot] or not squire.group() then return end
		return { slotName = name, selItemId = squire.set()[slot].selItemId, SetSelItemId = function(s, id) squire.put(slot, id); s.selItemId = squire.set()[slot].selItemId end }
	end
	local tabs = common.classes.ItemsTab
	local valid, save, load = tabs.IsItemValidForSlot, tabs.Save, tabs.Load
	function tabs:IsItemValidForSlot(item, name, ...)
		local slot = name:match("^Squire (.+)$")
		if not slot then return valid(self, item, name, ...) end
		if not squire.uses[slot] then return false end
		local w = data.weaponTypeInfo[item.type]
		if slot:find("^Weapon") and not (w and w.melee and item.type ~= "Talisman") and not (item.base.armour and item.type ~= "Focus") then return false end
		return valid(self, item, slot, squire.set(self))
	end
	function tabs:Save(...)
		local set, used = squire.set(self), false
		for _, k in ipairs(squire.slots) do used = used or set[k].selItemId ~= 0 end
		if used then table.insert(self.itemSetOrderList, set.id) end
		local out = save(self, ...)
		if used then table.remove(self.itemSetOrderList) end
		return out
	end
	function tabs:Load(...)
		local out = load(self, ...)
		for i = #self.itemSetOrderList, 1, -1 do if self.itemSets[self.itemSetOrderList[i]].title == squire.title then table.remove(self.itemSetOrderList, i) end end
		return out
	end
	-- "Melee Attacks, Warcries and Marks" with "Non-Talisman Melee Martial Weapons"
	function squire.can_use(ge)
		local t = ge.skillTypes or {}
		if ge.support or ge.fromItem or ge.fromTree or ge.hideFromSideBar or t[SkillType.Minion] or not (t[SkillType.Warcry] or t[SkillType.Mark] or t[SkillType.Attack] and t[SkillType.Melee]) then return false end
		for kind in pairs(ge.weaponTypes or { Any = true }) do
			local w = data.weaponTypeInfo[kind]
			if kind == "Any" or w and w.melee and kind ~= "Talisman" and kind ~= "None" then return true end
		end
		return false
	end
	-- What he has not in his hands for a skill
	function squire.unarmed_for(ge, tab)
		local one, two = squire.item("Weapon 1", tab), squire.item("Weapon 2", tab)
		if ge.skillTypes[SkillType.RequiresShield] then return not (two and two.base.armour) and "a shield" or nil end
		if ge.skillTypes[SkillType.DualWieldOnly] and not (two and two.base.weapon) then return "two weapons" end
		if not ge.weaponTypes or ge.weaponTypes[one and one.type or "None"] then return end
		local w, names = one and one.weaponData and one.weaponData[1], {}
		for kind in pairs(ge.weaponTypes) do
			local info = data.weaponTypeInfo[kind]
			if w and w.countsAsAll1H and info and info.oneHand and info.melee and kind ~= "None" then return end
			if info and kind ~= "None" then names[#names + 1] = kind end
		end
		table.sort(names)
		return table.concat(names, " / ")
	end
	-- The skills he uses: the first one of each gem
	function squire.gems(g)
		local out = {}
		for _, gem in ipairs(g.gemList) do local ge = effect(gem); if gem.enabled ~= false and ge.id ~= squire.id and ge.skillTypes and squire.can_use(ge) then out[#out + 1] = gem end end
		return out
	end
	-- What his gem gives him. Every skill he has a weapon for counts as used within the 8 seconds
	local function modsOf(skill, gems, tab)
		local e, out, count = skill.activeEffect, new("ModList"):ModList(), 0
		local set = e.grantedEffect.statSets[1]
		local all = ((set.levels[e.level] or {})[1] or 0) + math.min(20, e.quality or 0)
		for _, k in ipairs(ATTRIBUTES) do out:NewMod(k, "BASE", all, "Summon Squire") end
		for _, gem in ipairs(skill.socketGroup.gemList) do
			local gd, needs = gem.gemData or {}, {}
			if gem.enabled ~= false and effect(gem).id ~= squire.id then
				for _, k in ipairs(ATTRIBUTES) do if (gd["req" .. k] or 0) > 0 then needs[#needs + 1] = k end end
				for _, k in ipairs(needs) do out:NewMod(k, "BASE", #needs == 1 and 50 or 25, "Socketed Gem") end
			end
		end
		for _, gem in ipairs(gems) do if not squire.unarmed_for(effect(gem), tab) then count = count + 1 end end
		out:NewMod("ElementalResist", "BASE", 30, "Summon Squire")
		out:NewMod("DamageTaken", "MORE", -80, "Summon Squire")
		out:NewMod("Damage", "MORE", 20 * count, "Different Skills used")
		return out, 20 * count
	end
	function squire.hook(calcs)
		if calcs.studioSquire then return end
		calcs.studioSquire = true
		local env, build_mods, make, create = calcs.initEnv, calcs.buildActiveSkillModList, calcs.createMinionSkills, calcs.createActiveSkill
		-- The skills in his group are his, not the player's
		function calcs.initEnv(b, ...)
			local g, off = squire.group(b), {}
			for _, gem in ipairs(g and g.gemList or {}) do local ge = effect(gem); if gem.enabled and ge.id ~= squire.id and not ge.support then off[#off + 1] = gem; gem.enabled = false end end
			local res = { pcall(env, b, ...) }
			for _, gem in ipairs(off) do gem.enabled = true end
			if not res[1] then error(res[2], 0) end
			return unpack(res, 2, 5)
		end
		function calcs.buildActiveSkillModList(e, skill, ...)
			local ae = skill.activeEffect
			if ae.grantedEffect.id ~= squire.id then return build_mods(e, skill, ...) end
			local id, levels = squire.set(e.build.itemsTab).id, data.minionLevelTable
			local at, was = ae.level, levels[ae.level]
			ae.srcInstance.skillMinionItemSet, ae.srcInstance.skillMinionItemSetCalcs, levels[at] = id, id, e.build.characterLevel - 1
			local ok, err = pcall(build_mods, e, skill, ...)
			levels[at] = was
			if not ok then error(err, 0) end
		end
		function calcs.createMinionSkills(e, skill)
			if skill.activeEffect.grantedEffect.id ~= squire.id or not skill.socketGroup then return make(e, skill) end
			local gems, ids = squire.gems(skill.socketGroup), {}
			for i, gem in ipairs(gems) do ids[i] = effect(gem).id end
			local mods, more = modsOf(skill, gems, e.build.itemsTab)
			skill.studioGems, skill.studioAt, skill.studioMore = gems, 0, more
			skill.minion.minionData = setmetatable({ skillList = ids, modList = mods }, { __index = data.minions.StudioSquire })
			return make(e, skill)
		end
		function calcs.createActiveSkill(ae, supports, e, actor, group, summon)
			if not summon or not summon.studioGems then return create(ae, supports, e, actor, group, summon) end
			summon.studioAt = summon.studioAt + 1
			local gem, ge, key = summon.studioGems[summon.studioAt], ae.grantedEffect, e.mode == "CALCS" and "statSetCalcs" or "statSet"
			if gem then
				ae.level, ae.quality = math.max(1, math.min(#ge.levels, (gem.level or 1) + (gem.corruptLevel or 0))), gem.quality or 0
				ae[key].index = calcs.resolveStatSetIndex(ge, gem[key], ge.id)
			end
			-- PoB asks whether a support fits the skill that makes a minion; his supports have to fit his own skill
			local own = setmetatable({ skillTypes = copyTable(ge.skillTypes), minionSkillTypes = false }, { __index = summon })
			local made = create(ae, supports, e, actor, group, own)
			if gem and squire.unarmed_for(ge, e.build.itemsTab) then ae[key].skillFlags.disable = true end
			return made
		end
	end
	-- An item tried in one of his slots goes into his set for that calculation
	function squire.try(calc, override, ...)
		local slot = override and tostring(override.repSlotName):match("^Squire (.+)$")
		if not slot then return calc(override, ...) end
		local tab, set, rest = build.itemsTab, squire.set(), {}
		local one, two = set["Weapon 1"].selItemId, set["Weapon 2"].selItemId
		local was = set[slot].selItemId
		for k, v in pairs(override) do if k ~= "repSlotName" and k ~= "repItem" then rest[k] = v end end
		tab.items[-1] = override.repItem
		local ok, out = pcall(function(...) squire.put(slot, override.repItem and -1 or 0); return calc(rest, ...) end, ...)
		set["Weapon 1"].selItemId, set["Weapon 2"].selItemId = one, two
		set[slot].selItemId, tab.items[-1] = was, nil
		if not ok then error(out, 0) end
		return out
	end
	-- The damage of each of his skills while he is the main one, measured once for each calculation of the build.
	-- The strongest counts until the player chooses another
	function squire.measure()
		local g, at = squire.group()
		local main = build.calcsTab.mainEnv and build.calcsTab.mainEnv.player.mainSkill
		if not g or at ~= build.mainSocketGroup or not main or not main.studioGems then squire.damage = nil; return end
		if squire.of == build.calcsTab.mainOutput then return end
		local gem, best, rows = main.activeEffect.srcInstance, 1, array({})
		local was = gem.skillMinionSkill or 1
		local ok, err = pcall(function()
			for i, s in ipairs(main.minion.activeSkillList) do
				gem.skillMinionSkill = i
				local _, o = build.calcsTab.calcs.getMiscCalculator(build)
				rows[i] = { name = clean(s.activeEffect.grantedEffect.name), dps = num(o.CombinedDPS) or 0 }
				if rows[i].dps > rows[best].dps then best = i end
			end
		end)
		gem.skillMinionSkill = was
		if not ok then error(err, 0) end
		if not gem.studioChosen and best ~= was then gem.skillMinionSkill = best; build.buildFlag = true; runCallback("OnFrame") end
		squire.damage, squire.of = rows, build.calcsTab.mainOutput
	end
	-- He as the page shows him; nothing for a character without him
	function squire.describe(describeItem)
		local g, at = squire.group()
		if not g then return nil end
		local tab, player, skill = build.itemsTab, build.calcsTab.mainEnv.player, nil
		for _, s in ipairs(player.activeSkillList) do if s.activeEffect.grantedEffect.id == squire.id then skill = s end end
		local level = math.max(1, build.characterLevel - 1)
		local out = { group = at, level = level, skills = squire.damage, more = skill and skill.studioMore or 0, sockets = { used = #g.gemList - 1, max = squire.sockets() }, attributes = {}, items = array({}), lacks = array({}) }
		local db = new("ModDB"):ModDB()
		db.actor = { output = {}, modDB = db }
		if skill and skill.minion then for _, m in ipairs(skill.minion.minionData.modList) do db:AddMod(m) end end
		for i, k in ipairs(squire.slots) do
			local item = squire.item(k)
			out.items[i] = describeItem(squire.slot("Squire " .. k))
			if item then db:AddList(item.modList or item.slotModList[k == "Weapon 2" and 2 or 1]) end
		end
		local gains = player.modDB
		for k, word in pairs({ Str = "Strength", Dex = "Dexterity" }) do
			if gains:Flag(nil, word .. "AddedToCompanions") then db:NewMod(k, "BASE", player.output[k] or 0, "Player") end
			if gains:Flag(nil, word .. "AddedToMinions") then db:NewMod(k, "BASE", player.output[k] or 0, "Player") end
		end
		if gains:Flag(nil, "HalfStrengthAddedToMinions") then db:NewMod("Str", "BASE", (player.output.Str or 0) * 0.5, "Player") end
		for _, k in ipairs(ATTRIBUTES) do out.attributes[k] = math.floor(calcLib.val(db, k) + 0.5) end
		local function lack(what, name, need, have) if (need or 0) > have then table.insert(out.lacks, { what = what, name = clean(name), need = need, have = have }) end end
		for _, k in ipairs(squire.slots) do
			local item = squire.item(k)
			local r = item and item.requirements or {}
			lack("level", item and (item.title or item.name), r.level, level)
			for _, x in ipairs(ATTRIBUTES) do lack(x, item and (item.title or item.name), r[x:lower() .. "Mod"], out.attributes[x]) end
		end
		for _, gem in ipairs(squire.gems(g)) do
			local gone = squire.unarmed_for(effect(gem))
			if gone then table.insert(out.lacks, { what = "weapon", name = effect(gem).name, needs = gone }) end
			lack("level", effect(gem).name, gem.reqLevel, level)
			for _, x in ipairs(ATTRIBUTES) do lack(x, effect(gem).name, gem["req" .. x], out.attributes[x]) end
		end
		return out
	end
	-- What only measures an item for one of his slots does it with him as the main skill, whatever that is now
	local MEASURES = { try_item = true, uniques = true, item_options = true, edit_item = true, item_tip = true }
	function squire.call(fn, a)
		local _, his = squire.group(name and build or { skillsTab = { socketGroupList = {} } })
		if not his or not MEASURES[fn] or not (a.slot == "Squire" or tostring(a.slot):find("^Squire ")) then return M[fn](a) end
		local main = build.mainSocketGroup
		local function show(i) if build.mainSocketGroup ~= i then build.mainSocketGroup = i; build.buildFlag = true; runCallback("OnFrame") end end
		local ok, res = pcall(function() show(his); squire.looked = true; return M[fn](a) end)
		squire.looked = false
		show(main)
		if not ok then error(res, 0) end
		return res
	end
	function squire.sockets() return build.characterLevel >= 90 and 6 or 5 end
end
-- PoB keeps the damage of a minion apart from the player's, so a minion skill has a DPS of 0. Everything here ranks by one
-- number: the sum of both, as PoB's own power report has it. It is the damage of one minion
do
	local class = common.classes.CalcsTab
	local built = class.BuildOutput
	local function withMinion(out)
		local dps = type(out) == "table" and type(out.Minion) == "table" and out.Minion.CombinedDPS
		if dps and not out.StudioMinionDPS then out.StudioMinionDPS, out.CombinedDPS = dps, (out.CombinedDPS or 0) + dps end
		return out
	end
	-- A skill PoB shows as damage per use has one average hit for CombinedDPS: speed and ailments would be worth nothing in
	-- every ranking. It gets the sum every other skill has: hits per second, Impale, damage over time
	local function perSecond(calcs)
		if calcs.studioPerSecond then return end
		calcs.studioPerSecond = true
		local offence = calcs.offence
		function calcs.offence(env, actor, skill, ...)
			local res = { offence(env, actor, skill, ...) }
			local o, d = actor.output, skill and skill.skillData
			local rate = o and (o.HitSpeed or o.Speed)
			-- Warcries at their maximum hit: the player asked to see one hit
			if d and d.showAverage and (rate or 0) > 0 and (o.TotalDPS or 0) > 0 and not skill.skillModList:Flag(nil, "Condition:WarcryMaxHit") then
				o.CombinedDPS = (o.TotalDPS + (o.ImpaleDPS or 0) * rate + (o.TotalDotDPS or 0)) * math.max(1, o.CullMultiplier or 1) * (o.ReservationDpsMultiplier or 1)
			end
			return unpack(res)
		end
	end
	function class:BuildOutput(...)
		local calcs = self.calcs
		squire.hook(calcs)
		perSecond(calcs)
		-- PoB makes this function anew for every build it opens
		if calcs.getMiscCalculator ~= calcs.studioMinion then
			local first = calcs.getMiscCalculator
			function calcs.getMiscCalculator(...)
				local calc, base = first(...)
				return function(...) return withMinion(squire.try(calc, ...)) end, withMinion(base)
			end
			calcs.studioMinion = calcs.getMiscCalculator
		end
		built(self, ...)
		withMinion(self.mainOutput)
	end
end
-- PoB keeps what a radius jewel gives between calculations, and gives the first passive in its circle the lines of the jewel
-- that was there before: a jewel tried in a socket then has other numbers than the same jewel worn. So it is forgotten then
local function freshRadius(calcs)
	if calcs.studioRadius then return end
	calcs.studioRadius = true
	local first, last = calcs.initEnv, nil
	function calcs.initEnv(b, mode, override, ...)
		-- Which jewels this calculation has. Making the lines again costs time, so only when they are others
		local now = {}
		for id, item in pairs(b.spec.jewels) do if item ~= 0 then now[#now + 1] = id .. "=" .. item end end
		table.sort(now)
		if override and override.repSlotName and override.repSlotName:find("^Jewel %d") then now[#now + 1] = override.repSlotName .. ":" .. (override.repItem and override.repItem.raw or "") end
		local key = table.concat(now, "|")
		if key ~= last then
			for _, c in pairs(GlobalCache.cachedData or {}) do if type(c) == "table" then c.radiusJewelData = nil end end
			last = key
		end
		return first(b, mode, override, ...)
	end
end
-- What the notables in the circle of a Timeless jewel became. The number on the jewel does not tell (the game asks its server),
-- so PoB leaves them as they were; the player names them. Kept in the saved tree, where PoB itself passes over it
local function conqueror(item) local c = item and item.jewelData and item.jewelData.conqueredBy return c and c.conqueror and c end
local function seenKey(c) return c.conqueror.type .. ":" .. c.conqueror.id .. ":" .. c.id end
local function seenIn(spec, socket)
	local c, seen = conqueror(build.itemsTab.items[spec.jewels[socket] or 0]), (spec.studioSeen or {})[socket]
	return c and seen and seen.jewel == seenKey(c) and seen.nodes or nil
end
do
	local class = common.classes.PassiveSpec
	local depends, save, load = class.BuildAllDependsAndPaths, class.Save, class.Load
	function class:BuildAllDependsAndPaths(...)
		local out = depends(self, ...)
		local by
		for socket in pairs(self.studioSeen or {}) do
			for id, became in pairs(self.allocNodes[socket] and seenIn(self, socket) or {}) do
				if not by then by = {}; for _, l in ipairs(self.tree.legion.nodes) do by[l.id] = l end end
				local n = self.nodes[id]
				if n and n.conqueredBy and n.type == "Notable" and by[became] then self:ReplaceNode(n, by[became]) end
			end
		end
		return out
	end
	function class:Save(xml, ...)
		local out = save(self, xml, ...)
		for socket, seen in pairs(self.studioSeen or {}) do
			local list = {}
			for id, became in pairs(seen.nodes) do list[#list + 1] = id .. "=" .. became end
			table.sort(list)
			if #list > 0 then xml[#xml + 1] = { elem = "StudioTimeless", attrib = { socket = tostring(socket), jewel = seen.jewel, nodes = table.concat(list, ",") } } end
		end
		return out
	end
	function class:Load(xml, ...)
		self.studioSeen = {}
		for _, e in ipairs(xml) do
			if type(e) == "table" and e.elem == "StudioTimeless" and tonumber(e.attrib.socket) then
				local nodes = {}
				for id, became in (e.attrib.nodes or ""):gmatch("(%d+)=([%w_]+)") do nodes[tonumber(id)] = became end
				self.studioSeen[tonumber(e.attrib.socket)] = { jewel = e.attrib.jewel, nodes = nodes }
			end
		end
		return load(self, xml, ...)
	end
end
-- PoB leaves out of a saved config what equals its default of the moment, and that moves with the boss chosen: a 0 the player
-- set would be gone after every load. Only what a new config set holds by itself may be left out
do
	local class = common.classes.ConfigTab
	local save = class.Save
	function class:Save(xml)
		local fresh = self:CreateConfigSet(-1).input
		self.configSets[-1] = nil
		self.GetDefaultState = function(_, id) return fresh[id] end
		local ok, err = pcall(save, self, xml)
		self.GetDefaultState = nil
		if not ok then error(err, 0) end
	end
end
local function recalc() build.buildFlag = true; runCallback("OnFrame") end
local function need() if not name then fail("No build is open. Load or create one first.") end freshRadius(build.calcsTab.calcs) end
-- What the skill takes from Mana, Life and energy shield in a second of steady use, and what comes back: regeneration and
-- drain, and leech while it hits. lasts: seconds until empty; nothing when it can go on. idle: the same without a hit.
-- Flasks, kills and the recharge of energy shield are not in it.
local function poolsOf(out)
	local list, shared = array({}), out.EnergyShieldProtectsMana
	for _, p in ipairs({ { "Mana", "ManaUnreserved", "Mana" }, { "Life", "LifeUnreserved", "Life" }, { "EnergyShield", "EnergyShield", "ES" } }) do
		local pool, size = p[1], num(out[p[2]]) or 0
		local cost = (num(out[p[3] .. "PerSecondCost"]) or 0) + (num(out[p[3] .. "PercentPerSecondCost"]) or 0) / 100 * (num(out[pool]) or 0)
		local regen, leech = num(out["Net" .. pool .. "Regen"]) or num(out[pool .. "RegenRecovery"]) or 0, num(out[pool .. "LeechGainRate"]) or 0
		-- Eldritch Battery and its like: energy shield pays the Mana cost first, then Mana does
		if shared and pool == "EnergyShield" then size, regen, leech = size + (num(out.ManaUnreserved) or 0), regen + (num(out.ManaRegenRecovery) or 0), leech + (num(out.ManaLeechGainRate) or 0) end
		if size > 0 and (cost > 0 or regen ~= 0 or leech > 0) then
			local net, once = regen + leech - cost, num(out[p[3] .. "Cost"]) or 0
			list[#list + 1] = { pool = pool, size = size, cost = num(cost), regen = regen, leech = leech, net = num(net), lasts = net < 0 and num(size / -net) or nil,
				idle = net >= 0 and regen < 0 and num(size / -regen) or nil, uses = once > 0 and math.floor(size / once) or nil }
		end
	end
	return list
end
local function pick(out)
	local t = {}
	for _, k in ipairs(STATS) do t[k] = num(out[k]) or (type(out.MainHand) == "table" and num(out.MainHand[k])) or nil end
	t.HitRate = num(out.HitSpeed) or t.Speed
	if (out.StudioMinionDPS or 0) > 0 and out.StudioMinionDPS == out.CombinedDPS then
		for _, k in ipairs({ "AverageHit", "Speed", "CritChance", "AverageBurstDamage" }) do t[k] = num(out.Minion[k]) or (type(out.Minion.MainHand) == "table" and num(out.Minion.MainHand[k])) or nil end
		t.HitRate = num(out.Minion.HitSpeed) or t.Speed
	end
	-- Gear of the Squire is judged by what he can take
	if squire.looked and out.Minion then t.TotalEHP = num(out.Minion.TotalEHP) end
	for _, p in ipairs(poolsOf(out)) do t[p.pool .. "Net"], t[p.pool .. "Lasts"] = p.net, p.lasts end
	return t
end
local function snapshot() return { xml = build:SaveDB("studio"), name = name } end

-- ---------- mod tags
-- PoB counts equipped items "with a Fire modifier" by the tags of their implicit and explicit lines. An item copied as plain
-- text (poe.ninja, the game) has none, so they are looked up in PoB's own mod lists. Lines that have tags keep them.
-- (PoB writes "+(1-3) Charm Slot" where the game writes "+3 Charm Slots": plurals are the same line)
local function shape(line) return (clean(line):lower():gsub("[+-]?%(%-?[%d%.]+%-%-?[%d%.]+%)", "#"):gsub("[+-]?%d[%d%.]*", "#"):gsub("(%a%a%a)s%f[%A]", "%1")) end
-- Whether the numbers of an item's line lie within those of the mod's
local function inRange(modLine, line)
	local have, i = {}, 0
	for n in clean(line):gmatch("%d[%d%.]*") do have[#have + 1] = tonumber(n) end
	for piece in clean(modLine):gsub("%(%-?([%d%.]+)%-%-?([%d%.]+)%)", "%1~%2"):gmatch("%d[%d%.~]*") do
		i = i + 1
		local a, b = piece:match("^([%d%.]+)~([%d%.]+)$")
		a, b = tonumber(a or piece), tonumber(b or piece)
		if not a or not b or not have[i] or have[i] < math.min(a, b) or have[i] > math.max(a, b) then return false end
	end
	return i == #have
end
local modShapes, uniqueLines = {}, nil
-- Every mod of a list by the shape of each of its lines
local function byShape(mods)
	if not modShapes[mods] then
		local out = {}
		for id, mod in pairs(mods) do
			if type(mod) == "table" then
				for _, line in ipairs(mod) do
					local k = shape(line)
					out[k] = out[k] or {}
					table.insert(out[k], { id = tostring(id), mod = mod, line = line })
				end
			end
		end
		modShapes[mods] = out
	end
	return modShapes[mods]
end
-- The lines of a unique item as PoB has them, by its name
local function linesOfUnique(title)
	if not uniqueLines then
		uniqueLines = {}
		local function read(list)
			for _, raw in pairs(list) do
				if type(raw) == "table" then read(raw)
				elseif type(raw) == "string" then
					local first = raw:match("^%s*([^\r\n]+)")
					if first then local k = clean(first):lower(); uniqueLines[k] = uniqueLines[k] or {}; table.insert(uniqueLines[k], raw) end
				end
			end
		end
		read(build.data.uniques)
	end
	local list = uniqueLines[title:lower()]
	if not list then return end
	if not list.byShape then
		list.byShape = {}
		for _, raw in ipairs(list) do
			local ok, item = pcall(function() return new("Item"):Item("Rarity: UNIQUE\n" .. raw:gsub("^%s+", "")) end)
			for _, k in ipairs(ok and { "implicitModLines", "explicitModLines" } or {}) do
				for _, l in ipairs(item[k] or {}) do
					local at = shape(l.line)
					list.byShape[at] = list.byShape[at] or {}
					table.insert(list.byShape[at], { line = l.line, tags = l.modTags or {} })
				end
			end
		end
	end
	return list.byShape
end
local function pickLine(list, line)
	local best
	for _, x in ipairs(list or {}) do
		local score = (inRange(x.line, line) and 2 or 0) + (#x.tags > 0 and 1 or 0)
		if not best or score > best.score then best = { score = score, tags = x.tags } end
	end
	return best and best.tags
end
-- A mod of one line first. One of several lines only when the item has them all, or a plain resistance would take the tags
-- of "Fire and Chaos". Then what can roll on this item, then what fits the numbers.
local function modOf(item, line, has)
	local pools, key, best = {}, shape(line), nil
	if item.affixes then pools[1] = item.affixes end
	for _, k in ipairs({ item.type == "Jewel" and "Jewel" or "Item", "Desecrated", "Corruption", "Bloodmarked", "Exclusive" }) do
		if build.data.itemMods[k] and build.data.itemMods[k] ~= item.affixes then pools[#pools + 1] = build.data.itemMods[k] end
	end
	for at, pool in ipairs(pools) do
		for _, c in ipairs(byShape(pool)[key] or {}) do
			local whole = true
			for _, l in ipairs(c.mod) do whole = whole and has[shape(l)] end
			if whole then
				local ok, weight = pcall(item.GetModSpawnWeight, item, c.mod)
				local rank = { #c.mod == 1 and 0 or 1, (at == 1 and item.affixes and ok and weight > 0) and 0 or at, inRange(c.line, line) and 0 or 1 }
				local better = not best
				for i = 1, best and 3 or 0 do if rank[i] ~= best.rank[i] then better = rank[i] < best.rank[i]; break end if i == 3 then better = c.id < best.id end end
				if better then best = { rank = rank, id = c.id, mod = c.mod } end
			end
		end
	end
	return best and best.mod
end
local function isUnique(item) return item.rarity == "UNIQUE" or item.rarity == "RELIC" end
-- Gives the lines of an item the tags they lack. Returns the lines nothing is known of, and whether something changed
local function fillTags(item)
	local unknown, changed, has = {}, false, {}
	if not item.base then return unknown, changed end
	local unique = isUnique(item) and item.title and linesOfUnique(clean(item.title))
	for _, k in ipairs({ "implicitModLines", "explicitModLines" }) do for _, l in ipairs(item[k] or {}) do has[shape(l.line)] = true end end
	for _, k in ipairs({ "implicitModLines", "explicitModLines" }) do
		for _, l in ipairs(item[k] or {}) do
			if #(l.modTags or {}) == 0 and not l.enchant and not l.rune and not l.line:find("^Grants Skill: ") then
				local tags = unique and pickLine(unique[shape(l.line)], l.line)
				if not tags and item.base.implicit then
					local i = 1
					for line in item.base.implicit:gmatch("[^\n]+") do
						if not tags and shape(line) == shape(l.line) then tags = item.base.implicitModTypes and item.base.implicitModTypes[i] or {} end
						i = i + 1
					end
				end
				if not tags then local mod = modOf(item, l.line, has); tags = mod and (mod.modTags or {}) end
				if not tags then if item:CheckModLineVariant(l) then unknown[#unknown + 1] = clean(l.line) end
				elseif #tags > 0 then l.modTags, changed = copyTable(tags), true end
			end
		end
	end
	if changed then item:BuildAndParseRaw() end
	return unknown, changed
end
local function slotOf(id)
	for _, s in ipairs(build.itemsTab.orderedSlots) do if s.selItemId == id then return s.slotName end end
end
local untagged
local function tagItems()
	local any = false
	untagged = array({})
	for _, id in ipairs(build.itemsTab.itemOrderList) do
		local item = build.itemsTab.items[id]
		if item then
			local unknown, changed = fillTags(item)
			any = any or changed
			for _, line in ipairs(unknown) do untagged[#untagged + 1] = { item = clean(item.title or item.name), slot = slotOf(id), line = line } end
		end
	end
	return any
end
local function open(s)
	loadBuildFromXML(s.xml, s.name)
	-- On a passive tree it does not know PoB goes back to its list of builds, with a popup and no error
	if not build.spec or launch.promptMsg or main.mode ~= "BUILD" then
		-- PoB keeps the half-made passive tree of this build, and the next one trips over it
		launch.promptMsg, build.treeTab, main.popups = nil, nil, {}
		fail("PoB could not load this build")
	end
	name = s.name
	if tagItems() then recalc() end
	-- A skill that an item grants gets its group in the first calculation and its skill in the next
	for _, g in ipairs(build.skillsTab.socketGroupList) do if g.source and #(g.displaySkillList or {}) == 0 then recalc(); break end end
end
-- Runs a change; a failure puts the build back as it was
local function change(f)
	need()
	local before = snapshot()
	local ok, err = pcall(f)
	if ok then ok, err = pcall(recalc) end
	if not ok then open(before); error(err, 0) end
	undo[#undo + 1] = before
	if #undo > 50 then table.remove(undo, 1) end
	return M.state()
end

local function node(id)
	local n = build.spec.nodes[tonumber(id) or -1]
	if not n then fail("There is no passive " .. tostring(id) .. " on this tree") end
	return n
end
local function setCount() local env = build.calcsTab.mainEnv return build.itemsTab:GetWeaponSetCount(env and env.modDB) end
-- 0 is the main tree
local function whichSet(n)
	n = n or 0
	if n < 0 or n > setCount() then fail("weapon_set is 1 to " .. setCount() .. ", or 0 for the main tree") end
	return n
end
-- A point spent on the main tree is spent once; one of the weapon sets is spent once for a passive in every set, so the
-- fullest set counts. Free passives (quest rewards, free masteries) cost nothing.
local function cost()
	local main, sets = 0, { 0, 0, 0 }
	for _, n in pairs(build.spec.allocNodes) do
		if n.type ~= "ClassStart" and n.type ~= "AscendClassStart" and not n.isFreeAllocate and not n.ascendancyName then
			local m = n.allocMode or 0
			if m > 0 then sets[m] = sets[m] + 1 else main = main + 1 end
		end
	end
	return main + math.max(sets[1], sets[2], sets[3]), main, sets
end
local function mainOutput(k) return (build.calcsTab.mainOutput or {})[k] or 0 end
local function setMax() return build.maxWeaponSets + mainOutput("PassivePointsToWeaponSetPoints") end
-- As poe.ninja counts: a free Weapon Mastery is a point used and a point given
local function points()
	local used, main, sets = cost()
	local _, asc = build.spec:CountAllocNodes()
	local free = { 0, 0, 0 }
	for _, n in pairs(build.spec.allocNodes) do if n.isFreeAllocate and (n.allocMode or 0) > 0 then free[n.allocMode] = free[n.allocMode] + 1 end end
	local mastery = math.max(free[1], free[2], free[3])
	local from = { level = build.characterLevel - 1, quests = build.maxWeaponSets, ascendancy = mainOutput("ExtraPoints"), free_mastery = mastery, league = 0 }
	local at, list = from.level + from.quests + from.ascendancy + mastery, array({})
	used = used + mastery
	for i = 1, setCount() do list[i] = sets[i] end
	-- In a league where a Martyr gave everyone a passive point. PoB does not know it; a build that spends one more than PoB's count has it
	if used > at then from.league, at = 1, at + 1 end
	return { used = used, main = main, weapon_sets = list, weapon_set_max = setMax(), at_level = at, from = from, over = math.max(0, used - at), ascendancy = asc }
end
local function label(i) local g = build.skillsTab.socketGroupList[i] return g and clean(g.displayLabel or g.label) end
local function setAttribute(a)
	if a and not ATTR[a] then fail("attribute is str, dex or int") end
	build.spec.attributeIndex = ATTR[a or "str"]
end
local function take(n)
	if n.alloc then return end
	if n.ascendancyName and n.ascendancyName ~= build.spec.curAscendClassBaseName and n.ascendancyName ~= build.spec.curAscendClassName then fail(n.dn .. " belongs to " .. n.ascendancyName) end
	build.spec:AllocNode(n)
	if not n.alloc then fail("PoB cannot take " .. n.dn .. " (" .. n.id .. "): no path, or it needs a weapon set") end
end
local function drop(n)
	if n.type == "ClassStart" or n.type == "AscendClassStart" then fail("The start of the tree cannot be removed") end
	if n.alloc then build.spec:DeallocNode(n) end
end
local function allocated()
	local t = {}
	for id, n in pairs(build.spec.allocNodes) do if n.type ~= "ClassStart" and n.type ~= "AscendClassStart" then t[id] = n.allocMode or 0 end end
	return t
end
-- Passives taken before and after, now for another weapon set
local function moved(a, b)
	local out = array({})
	for id, set in pairs(a) do if b[id] and b[id] ~= set then out[#out + 1] = id end end
	table.sort(out)
	return out
end
local function diff(a, b)
	local out = array({})
	for id in pairs(a) do if not b[id] then out[#out + 1] = id end end
	table.sort(out)
	return out
end

-- Opens another build; a failure puts the last one back
local function replace(f)
	local before = name and snapshot()
	mainOf = {}
	local ok, err = pcall(f)
	if not ok then
		if before then open(before) else name = nil; newBuild() end
		error(err, 0)
	end
	if before then undo[#undo + 1] = before end
	if #undo > 50 then table.remove(undo, 1) end
	return M.state()
end

function M.new(a) return replace(function()
	newBuild()
	local cls
	for id, c in pairs(build.spec.tree.classes) do if c.name:lower() == tostring(a.class):lower() then cls = id end end
	if not cls then fail("Unknown class " .. tostring(a.class)) end
	build.spec:SelectClass(cls)
	if a.ascendancy then
		local asc
		for id, c in pairs(build.spec.tree.classes[cls].classes) do if c.name:lower() == a.ascendancy:lower() then asc = id end end
		if not asc then fail("Unknown ascendancy " .. a.ascendancy) end
		build.spec:SelectAscendClass(asc)
	end
	if a.level then build.characterLevel = math.max(1, math.min(100, a.level)); build.characterLevelAutoMode = false end
	name = build.spec.tree.classes[cls].name
	recalc()
end) end

local function readCode(a)
	local xml = a.xml
	local link = type(a.code) == "string" and a.code:match("^%s*https?://(%S+)")
	if link and link:find("^[%w.]*poe%.ninja/") then fail("poe.ninja does not let other programs read builds from it. Open the link, press Copy at its Path of Building code and paste that") end
	if link then fail("This is a link: paste the Path of Building code itself") end
	if not xml and a.code then
		local raw = common.base64.decode((a.code:gsub("%s", ""):gsub("-", "+"):gsub("_", "/")))
		xml = raw and Inflate(raw)
	end
	if not xml or not xml:find("<PathOfBuilding2", 1, true) or not xml:find("<Build[%s>/]") then fail("This is not a Path of Building code for PoE2") end
	return xml
end
-- A code made without charm slots 4 to 6 still carries the charms worn there, as items in no slot. They go into the slots
-- the gear gives. A code that names slot 4 knows those slots, so an empty one there was left empty on purpose.
local function wearCharms(xml)
	if xml:find('name="Charm 4"', 1, true) then return end
	local tab, taken, spare = build.itemsTab, {}, {}
	local limit = math.min(build.calcsTab.mainOutput.CharmLimit or 0, 6)
	if limit <= 3 then return end
	for i = 1, 3 do if (tab.slots["Charm " .. i].selItemId or 0) == 0 then return end end
	for _, set in pairs(tab.itemSets) do
		for _, s in pairs(set) do if type(s) == "table" and s.selItemId then taken[s.selItemId] = true end end
	end
	for _, id in ipairs(tab.itemOrderList) do
		local item = tab.items[id]
		if item and item.base and item.base.type == "Charm" and not taken[id] then spare[#spare + 1] = item end
	end
	if #spare == 0 then return end
	local worn, left = array({}), array({})
	for i, item in ipairs(spare) do
		local slot = i + 3 <= limit and tab.slots["Charm " .. (i + 3)]
		if slot then slot:SetSelItemId(item.id) end
		table.insert(slot and worn or left, clean(item.title or item.name))
	end
	tab:PopulateSlots()
	recalc()
	return worn, left
end
function M.load(a)
	local xml, worn, left = readCode(a)
	local state = replace(function() open({ xml = xml, name = a.name or "Imported build" }); worn, left = wearCharms(xml) end)
	state.charms_worn, state.charms_left = worn, left
	state.untagged_lines = untagged
	state.config_hints = M.describe.config_hints(true)
	return state
end

function M.state()
	if not name then return { open = false } end
	squire.measure()
	local spec = build.spec
	local nodes, sets, texts, skills = array({}), {}, {}, array({})
	local choice = { str = 0, dex = 0, int = 0, other = 0, unset = array({}) }
	for id, n in pairs(spec.allocNodes) do
		nodes[#nodes + 1] = id
		if (n.allocMode or 0) > 0 then sets[tostring(id)] = n.allocMode end
		if n.isAttribute then
			texts[tostring(id)] = n.dn
			local k = ({ Strength = "str", Dexterity = "dex", Intelligence = "int" })[n.dn]
			if n.dn == "Attribute" then table.insert(choice.unset, id) else choice[k or "other"] = choice[k or "other"] + 1 end
		end
	end
	table.sort(nodes); table.sort(choice.unset)
	for i, g in ipairs(build.skillsTab.socketGroupList) do skills[i] = clean(g.displayLabel or g.label) end
	return {
		open = true, name = name, class = spec.curClassName, ascendancy = spec.curAscendClassName, level = build.characterLevel,
		tree = spec.treeVersion, latest_tree = latestTreeVersion, pob = launch.versionNumber, stats = pick(build.calcsTab.mainOutput), upkeep = M.describe.upkeep(), minion = M.describe.minion(), squire = squire.describe(M.describe.item), nodes = nodes, weapon_sets = sets, attributes = texts, attribute_choice = choice,
		points = points(), config = M.describe.config(), quest_rewards = M.describe.quest_rewards(), skills = skills, main_skill = build.mainSocketGroup, undo = #undo,
		groups = M.describe.groups(), items = M.describe.items(), charms = M.describe.charms(), gem_conflicts = M.describe.gem_conflicts(), affinities = M.describe.affinities(), weapons = M.describe.weapons(), empty_hands = M.describe.empty_hands(), config_hints = M.describe.config_hints(), item_sets = M.describe.sets(), jewel_radii = M.describe.jewel_radii(), timeless = M.describe.timeless(),
		weapon_set = build.itemsTab.activeItemSet.weaponSet, skill_weapon_set = build.calcsTab.mainEnv and build.calcsTab.mainEnv.weaponSet, weapon_set_count = setCount(),
	}
end

-- The curve PoB draws between two passives: centre, radius, both angles. Nil for a straight line
local function arc(a, b, orbit)
	local radii = build.spec.tree.orbitRadii
	if orbit ~= 0 and radii[math.abs(orbit) + 1] then
		local r, dx, dy = radii[math.abs(orbit) + 1], b.x - a.x, b.y - a.y
		local dist = math.sqrt(dx * dx + dy * dy)
		if dist == 0 or dist >= r * 2 then return end
		local perp = math.sqrt(r * r - dist * dist / 4) * (orbit > 0 and 1 or -1)
		local cx, cy = a.x + dx / 2 + perp * dy / dist, a.y + dy / 2 - perp * dx / dist
		return cx, cy, r, math.atan2(a.y - cy, a.x - cx), math.atan2(b.y - cy, b.x - cx)
	elseif orbit == 0 and a.g == b.g and a.o == b.o and a.o ~= 0 then
		local cx, cy = a.group.x, a.group.y
		return cx, cy, radii[a.o + 1], math.atan2(a.y - cy, a.x - cx), math.atan2(b.y - cy, b.x - cx)
	end
end

-- The whole tree for drawing: positions, curves and artwork names are PoB's own
function M.tree()
	need()
	local nodes, links = array({}), array({})
	for id, n in pairs(build.spec.nodes) do
		if n.x and n.y and n.dn and n.group and not n.isQuestReward and n.type ~= "OnlyImage" and n.type ~= "Mastery" then
			local text = array({})
			for _, s in ipairs(n.sd or {}) do text[#text + 1] = clean(s) end
			local o = n.overlay or {}
			nodes[#nodes + 1] = { id = id, x = math.floor(n.x), y = math.floor(n.y), name = n.dn, type = n.type, asc = n.ascendancyName, set_only = n.isOnlyWeaponSet and true or nil, stats = text,
				icon = n.icon, frame = o.alloc and array({ o.unalloc, o.path, o.alloc }) or nil }
			for _, c in ipairs(n.connections or {}) do
				local m = build.spec.nodes[c.id]
				if m and m.x then
					local cx, cy, r, a1, a2 = arc(n, m, c.orbit or 0)
					links[#links + 1] = cx and array({ id, c.id, num(cx), num(cy), num(r), math.floor(a1 * 1e4) / 1e4, math.floor(a2 * 1e4) / 1e4 }) or array({ id, c.id })
				end
			end
		end
	end
	return { version = build.spec.treeVersion, nodes = nodes, links = links }
end

function M.find(a)
	need()
	local q, out = tostring(a.query):lower(), array({})
	local number = tonumber(q:match("^%s*#?(%d+)%s*$"))
	for id, n in pairs(build.spec.nodes) do
		local text = clean(table.concat(n.sd or {}, "; "))
		if n.dn and id == number or n.dn and not n.isQuestReward and (n.dn:lower():find(q, 1, true) or text:lower():find(q, 1, true)) then
			out[#out + 1] = { id = id, name = n.dn, type = n.type, stats = text, taken = n.alloc or false, points = not n.alloc and n.pathDist and n.pathDist < 1000 and n.pathDist or nil, ascendancy = n.ascendancyName }
		end
	end
	table.sort(out, function(x, y)
		if (x.id == number) ~= (y.id == number) then return x.id == number end
		if (x.points or 9999) ~= (y.points or 9999) then return (x.points or 9999) < (y.points or 9999) end
		return x.id < y.id
	end)
	local total = #out
	for i = total, 31, -1 do out[i] = nil end
	for _, o in ipairs(out) do o.conditions = M.describe.conditions(build.spec.nodes[o.id]) end
	return { total = total, nodes = out }
end

local function worn()
	local t = {}
	for _, s in ipairs(build.itemsTab.orderedSlots) do if not s.nodeId then t[s] = s.selItemId or 0 end end
	return t
end
-- Losing Giant's Blood and the like makes PoB take off what can no longer be held
local function takenOff(was)
	local out = array({})
	for s, id in pairs(was) do
		if id ~= 0 and (s.selItemId or 0) == 0 then local i = build.itemsTab.items[id]; out[#out + 1] = { slot = s.slotName, name = i and clean(i.title or i.name) } end
	end
	table.sort(out, function(x, y) return x.slot < y.slot end)
	return out
end
-- Tree changes that are put back afterwards, with the gear PoB took off on the way and the weapon sets it took from skills.
-- Should anything else differ, the build is opened again as it was: build.spec is then a new one.
local function dry(f)
	need()
	local before, spec, state, was, ticked = snapshot(), build.spec, build.spec:CreateUndoState(), worn(), {}
	for i, g in ipairs(build.skillsTab.socketGroupList) do ticked[i] = { g, g.set1, g.set2, g.set3 } end
	local ok, res = pcall(f)
	spec:RestoreUndoState(state)
	spec:BuildAllDependsAndPaths()
	for s, id in pairs(was) do if (s.selItemId or 0) ~= id then s:SetSelItemId(id) end end
	for _, t in ipairs(ticked) do t[1].set1, t[1].set2, t[1].set3 = t[2], t[3], t[4] end
	recalc()
	if snapshot().xml ~= before.xml then open(before) end
	if not ok then error(res, 0) end
	return res
end
local function edit(a)
	setAttribute(a.attribute)
	local set = whichSet(a.weapon_set)
	for _, id in ipairs(a.remove or {}) do drop(node(id)) end
	-- Nearest first: a set of connected passives is then taken along its own links, not along another way of PoB's
	local left = {}
	for _, id in ipairs(a.add or {}) do left[#left + 1] = node(id) end
	build.spec.allocMode = set
	local ok, err = pcall(function()
		while #left > 0 do
			local at = 1
			for i, n in ipairs(left) do if (n.pathDist or 1000) < (left[at].pathDist or 1000) then at = i end end
			take(table.remove(left, at))
		end
	end)
	build.spec.allocMode = 0
	if not ok then error(err, 0) end
end

function M.try(a)
	need()
	local before, had, was = pick(build.calcsTab.mainOutput), allocated(), worn()
	return dry(function()
		edit(a); recalc()
		local now = allocated()
		return { before = before, after = pick(build.calcsTab.mainOutput), added = diff(now, had), removed = diff(had, now), moved = moved(had, now), unequipped = takenOff(was), config = M.describe.config() }
	end)
end
function M.change(a)
	need()
	if #(a.add or {}) + #(a.remove or {}) == 0 then fail("Give the passives to add or remove") end
	local had, before, was = allocated(), pick(build.calcsTab.mainOutput), worn()
	local s = change(function() edit(a) end)
	local now = allocated()
	s.before, s.added, s.removed, s.moved, s.unequipped = before, diff(now, had), diff(had, now), moved(had, now), takenOff(was)
	if #s.added + #s.removed + #s.moved == 0 then table.remove(undo); s.undo = #undo end
	return s
end
-- What to look at, not an edit of the build: there is nothing to undo
function M.main_skill(a)
	need()
	if not build.skillsTab.socketGroupList[a.group] then fail("There is no skill group " .. tostring(a.group)) end
	local was = build.mainSocketGroup
	build.mainSocketGroup = a.group
	recalc()
	if a.minion_skill then
		local main = build.calcsTab.mainEnv.player.mainSkill
		if not main.minion or not main.minion.activeSkillList[a.minion_skill] then
			build.mainSocketGroup = was
			recalc()
			fail("The minion of this group has no skill " .. a.minion_skill)
		end
		main.activeEffect.srcInstance.skillMinionSkill, main.activeEffect.srcInstance.studioChosen = a.minion_skill, true
		recalc()
	end
	return M.state()
end
-- Which attribute taken attribute passives give
function M.attribute(a)
	return change(function()
		if not a.attribute then fail("attribute is str, dex or int") end
		setAttribute(a.attribute)
		if #a.nodes == 0 then fail("Give the attribute passives to change") end
		for _, id in ipairs(a.nodes) do
			local n = node(id)
			if not n.isAttribute then fail(n.dn .. " (" .. id .. ") is not an attribute passive") end
			if not n.alloc then fail("Passive " .. id .. " is not taken") end
			build.spec:SwitchAttributeNode(n.id, ATTR[a.attribute])
		end
		build.spec:BuildAllDependsAndPaths()
	end)
end
function M.undo()
	if #undo == 0 then fail("Nothing to undo") end
	local main, was = build.mainSocketGroup, label(build.mainSocketGroup)
	local now, ok, err = snapshot(), pcall(open, undo[#undo])
	if not ok then open(now); error(err, 0) end
	table.remove(undo)
	if build.mainSocketGroup ~= main and label(main) == was then build.mainSocketGroup = main; recalc() end
	return M.state()
end
-- The open build was saved under another name: it goes by that one, also after undoing a change made to it before
function M.rename(a)
	need()
	for i = #undo, 1, -1 do if undo[i].name ~= name then break end undo[i].name = a.name end
	name = a.name
	return M.state()
end
function M.export()
	need()
	local xml = build:SaveDB("studio")
	return { xml = xml, code = (common.base64.encode(Deflate(xml)):gsub("+", "-"):gsub("/", "_")) }
end

local GOALS = { dps = { 1, 0 }, ehp = { 0, 1 }, balanced = { 1, 1 } }
local function pool(o) return (o.Life or 0) + (o.EnergyShield or 0) end
-- What the plan may not make worse. slack: a respec passes through weaker trees on its way
local function broken(o, base)
	local bad = array({})
	if (o.TotalEHP or 0) < (base.TotalEHP or 0) * 0.999 then bad[#bad + 1] = "EHP" end
	if pool(o) < pool(base) - 1 then bad[#bad + 1] = "Life + ES" end
	for _, k in ipairs({ "FireResist", "ColdResist", "LightningResist", "ChaosResist" }) do
		if (o[k] or 0) < math.min(base[k] or 0, 75) then bad[#bad + 1] = k end
	end
	if (o.SpiritUnreserved or 0) < math.min(base.SpiritUnreserved or 0, 0) then bad[#bad + 1] = "Spirit" end
	for _, k in ipairs({ "Str", "Dex", "Int" }) do
		if (o[k] or 0) < (o["Req" .. k] or 0) and (base[k] or 0) >= (base["Req" .. k] or 0) then bad[#bad + 1] = k end
	end
	return bad
end
-- An old passive tree taken to the newest one, as PoB's "Copy + Convert" does: the old tree stays in the build's list
local function convert()
	local old, was = build.spec, {}
	if old.treeVersion == latestTreeVersion then fail("The passive tree is already the newest one this PoB knows") end
	local function text(n) return clean(table.concat(n.sd or {}, " / ")) end
	for id, n in pairs(old.allocNodes) do
		if n.type ~= "ClassStart" and n.type ~= "AscendClassStart" then was[id] = { name = n.dn, big = n.isNotable or n.isKeystone or n.type == "Socket", ascendancy = n.ascendancyName, text = text(n) } end
	end
	local used, asc = old:CountAllocNodes()
	local r = { from = old.treeVersion, to = latestTreeVersion, before = pick(build.calcsTab.mainOutput), kept = 0, lost = array({}), lost_small = 0, changed = array({}) }
	build.treeTab:ConvertToVersion(latestTreeVersion, false, false)
	build.spec.studioSeen = old.studioSeen
	build.spec:BuildAllDependsAndPaths()
	recalc()
	for id, o in pairs(was) do
		local n = build.spec.allocNodes[id]
		if n then
			r.kept = r.kept + 1
			if o.big and text(n) ~= o.text then r.changed[#r.changed + 1] = { name = n.dn, was = o.text, now = text(n) } end
		elseif o.big then r.lost[#r.lost + 1] = { name = o.name, ascendancy = o.ascendancy, text = o.text }
		else r.lost_small = r.lost_small + 1 end
	end
	local function byName(x, y) return x.name < y.name end
	table.sort(r.lost, byName); table.sort(r.changed, byName)
	local left, ascLeft = build.spec:CountAllocNodes()
	r.points_freed, r.ascendancy_points_freed = math.max(0, used - left), math.max(0, asc - ascLeft)
	r.after = pick(build.calcsTab.mainOutput)
	r.worse = broken(r.after, r.before)
	return r
end
function M.convert_tree()
	local r
	local s = change(function() r = convert() end)
	s.converted = r
	return s
end
-- What converting would do, with the build put back
function M.try_convert_tree()
	need()
	if build.spec.treeVersion == latestTreeVersion then return convert() end
	local now = snapshot()
	local ok, r = pcall(convert)
	open(now)
	if not ok then error(r, 0) end
	return r
end


local function named(ids)
	local out = array({})
	for i, id in ipairs(ids) do local n = build.spec.nodes[id]; out[i] = { id = id, name = n and n.dn, type = n and n.type, stats = n and clean(table.concat(n.sd or {}, "; ")) or "", conditions = n and M.describe.conditions(n) or array({}) } end
	return out
end
-- Counted now, though nothing in the build brings it about
local function shaky(conditions) for _, c in ipairs(conditions) do if c.on and not c.sure then return true end end return false end
-- A plan for the points: first the best path per point, then many rounds of taking a few points back and spending them
-- again, keeping what is better, until the time is up. Changes nothing: the caller applies add and remove.
function M.plan(a)
	need()
	local goal = GOALS[a.goal or "dps"] or fail("goal is dps, ehp or balanced")
	local points, respec, reach = math.max(a.points or 0, 0), math.min(math.max(a.respec or 0, 0), 40), a.reach or 7
	if points + respec == 0 then fail("Give points to spend or points to move") end
	local spec, base, had, set = build.spec, pick(build.calcsTab.mainOutput), allocated(), whichSet(a.weapon_set)
	local uses = build.calcsTab.mainEnv.weaponSet
	if set > 0 and set ~= uses then fail("The main skill uses weapon set " .. uses .. ", so passives of set " .. set .. " do nothing for its numbers. Choose a main skill of set " .. set .. " first (studio_main_skill).") end
	if goal[1] > 0 and (base.CombinedDPS or 0) <= 0 then fail("The main skill does no damage in PoB, so there is no DPS to raise. Choose the main skill first.") end
	local function score(o) return goal[1] * math.log(math.max(o.CombinedDPS or 0, 1e-6)) + goal[2] * math.log(math.max(o.TotalEHP or 0, 1e-6)) end
	local start, budget = score(base), cost() + points
	local function left()
		local _, main, sets = cost()
		return set > 0 and math.min(budget - main, setMax()) - sets[set] or budget - main - math.max(sets[1], sets[2], sets[3])
	end
	-- Passives that let the off hand be held at all: PoB's calculator would keep the item on without them
	local holds = {}
	for flag, key in pairs({ GiantsBlood = "giantsBlood", InstrumentsOfPower = "instrumentsOfPower", LordOfTheWilds = "lordOfTheWilds", ArcaneArchery = "arcaneArchery" }) do
		for _, slot in ipairs({ "Weapon 2", "Weapon 2 Swap", "Weapon 2 Set 3" }) do
			local item = build.itemsTab.slots[slot] and build.itemsTab.items[build.itemsTab.slots[slot].selItemId or 0]
			local state = { giantsBlood = true, instrumentsOfPower = true, lordOfTheWilds = true, arcaneArchery = true }
			state[key] = false
			if item and not build.itemsTab:IsItemValidForSlot(item, slot, build.itemsTab.activeItemSet, state) then holds[flag] = true end
		end
	end
	local function needed(n) for flag in pairs(holds) do if n.modList and n.modList:Flag(nil, flag) then return true end end end
	-- The way to a passive for the set planned; PoB's own may start from a passive of another set
	local function wayTo(n)
		local root = n.pathRoot and n.pathRoot.allocMode or 0
		if set == 0 and root == 0 or #n.intuitiveLeapLikesAffecting > 0 then return n.path end
		return spec:GetAllocationPath(n, set)
	end
	local calcs, rounds, seed, worth, skipped = 0, 0, 20251206, {}, {}
	-- With only_sure, no way that has such a passive on it
	local function allowed(n, way)
		if not a.only_sure then return true end
		if shaky(M.describe.conditions(n)) then skipped[n.id] = math.min(skipped[n.id] or 1000, #way); return false end
		for _, p in ipairs(way) do if not p.alloc and shaky(M.describe.conditions(p)) then return false end end
		return true
	end
	local clock = os.clock()
	local stop = clock + math.min(math.max(a.seconds or 10, 1), 60)
	-- PoB keeps one calculator per drawn frame: the trees tried here need their own
	local function fresh() return build.calcsTab.calcs.getMiscCalculator(build) end
	local function random() seed = (seed * 16807) % 2147483647; return seed / 2147483647 end
	local function leaves(pred)
		local out = {}
		for _, n in pairs(spec.allocNodes) do
			if (n.type == "Normal" or n.type == "Notable" or n.type == "Keystone") and not n.ascendancyName and not n.isFreeAllocate and (n.allocMode or 0) == set and #n.depends == 1 and not needed(n) and (not pred or pred(n)) then out[#out + 1] = n end
		end
		table.sort(out, function(x, y) return x.id < y.id end)
		return out
	end
	local function moved() local c = 0; for id in pairs(had) do if not spec.allocNodes[id] then c = c + 1 end end return c end
	-- Spends what is left. worth remembers what a passive gave last time, so only the promising ones are computed again
	local function fill(noise, till)
		while true do
			local left = left()
			if left <= 0 or os.clock() > till then return end
			local calc, o = fresh()
			local nowOut = pick(o)
			local now, floor, cands, best, tried = score(nowOut), {}, {}, nil, 0
			for k, v in pairs(base) do floor[k] = math.min(v, nowOut[k] or v) end
			floor.ReqStr, floor.ReqDex, floor.ReqInt = nowOut.ReqStr, nowOut.ReqDex, nowOut.ReqInt
			for _, n in pairs(spec.nodes) do
				if not n.alloc and n.path and n.pathDist and n.pathDist >= 1 and n.pathDist <= math.min(left, reach) and not n.ascendancyName and not n.isQuestReward and not n.isOnlyWeaponSet
					and (n.type == "Notable" or n.type == "Keystone" and set == 0 or n.type == "Normal") and not n.isAttribute then
					local w, way = 1 + noise * random(), wayTo(n)
					if way and #way > 0 and #way <= math.min(left, reach) and allowed(n, way) then cands[#cands + 1] = { n = n, w = w, way = way, up = (worth[n.id] and random() > noise * 0.04) and worth[n.id] / #way * w or math.huge } end
				end
			end
			table.sort(cands, function(x, y) if x.up ~= y.up then return x.up > y.up end return x.n.id < y.n.id end)
			for _, c in ipairs(cands) do
				if best and tried >= 10 and c.up <= best.v then break end
				if os.clock() > till and best then break end
				local add = {}
				for _, p in ipairs(c.way) do add[p] = true end
				local out = calc({ addNodes = add })
				calcs, tried = calcs + 1, tried + 1
				local gain = score(out) - now
				worth[c.n.id] = gain
				local v = gain / #c.way * c.w
				if gain > 1e-7 and (not best or v > best.v) and #broken(pick(out), floor) == 0 then best = { n = c.n, v = v, way = c.way } end
			end
			if not best then return end
			spec:AllocNode(best.n, best.way)
			if not best.n.alloc then return end
		end
	end
	local function judge()
		local _, o = fresh()
		o = pick(o)
		return score(o) - 5 * #broken(o, base)
	end
	local found = dry(function()
		setAttribute(a.attribute)
		spec.allocMode = set
		-- The new points alone first: whatever the respec finds has to beat this, and a plan that fails in the end falls back on it
		fill(0, math.max(stop, clock + 15))
		local plain, asIs = judge(), spec:CreateUndoState()
		local first = allocated()
		if plain < start then plain = start end
		for _ = 1, respec do
			local calc, best = (fresh()), nil
			for _, n in ipairs(leaves()) do
				local s = score(calc({ removeNodes = { [n] = true } }))
				calcs = calcs + 1
				if not best or s > best.s then best = { n = n, s = s } end
			end
			if not best then break end
			spec:DeallocNode(best.n)
		end
		if respec > 0 then fill(0, math.max(stop, os.clock() + 10)) end
		local top, state = judge(), spec:CreateUndoState()
		if top <= plain or moved() > respec then top, state = plain, asIs; spec:RestoreUndoState(state); spec:BuildAllDependsAndPaths() end
		while os.clock() < stop do
			rounds = rounds + 1
			local want, last = 1 + math.floor(random() * math.min(9, points + respec)), nil
			for _ = 1, want do
				local free = moved() < respec
				local list = leaves(function(n) return free or not had[n.id] end)
				if #list == 0 then break end
				local n
				-- Mostly along the same branch: a whole detour has to go before another one fits
				if last and random() < 0.75 then for _, l in ipairs(list) do for _, o in ipairs(last.linked) do if o == l then n = l end end end end
				n = n or list[1 + math.floor(random() * #list)]
				spec:DeallocNode(n)
				last = n
			end
			fill(rounds % 3 == 0 and 0.15 or 0.9, stop)
			local s = judge()
			if s > top + 1e-9 and moved() <= respec then top, state = s, spec:CreateUndoState()
			else spec:RestoreUndoState(state); spec:BuildAllDependsAndPaths() end
		end
		local now = allocated()
		return { { diff(now, had), diff(had, now) }, { diff(first, had), diff(had, first) } }
	end)
	spec.allocMode = 0
	local res = { before = base, points_left = 0, calculations = calcs, rounds = rounds, seconds = num(os.clock() - clock), attribute = a.attribute or "str", weapon_set = set, config = M.describe.config() }
	res.only_sure, res.uncertain, res.config_hints = a.only_sure or false, array({}), M.describe.config_hints(true)
	local out = {}
	for id in pairs(skipped) do out[#out + 1] = id end
	local function big(id) return spec.nodes[id].type ~= "Normal" end
	table.sort(out, function(x, y) if big(x) ~= big(y) then return big(x) end if skipped[x] ~= skipped[y] then return skipped[x] < skipped[y] end return x < y end)
	for i = #out, 13, -1 do out[i] = nil end
	res.left_out = named(out)
	-- The numbers shown are those of the finished tree, computed the way the build will be
	local final
	for _, f in ipairs(found) do
		final = #f[1] + #f[2] > 0 and M.try({ add = f[1], remove = f[2], attribute = a.attribute, weapon_set = set }) or nil
		if final and score(final.after) > start + 1e-6 and #broken(final.after, base) == 0 then break end
		final = nil
	end
	if not final then
		res.add, res.remove, res.after, res.steps, res.worse, res.note = array({}), array({}), base, array({}), array({}), "Nothing better was found that keeps EHP, Life + ES, resistances, Spirit and attributes"
		res.add_nodes, res.remove_nodes = array({}), array({})
		res.points_left = points
		return res
	end
	res.add, res.remove, res.after, res.worse = final.added, final.removed, final.after, broken(final.after, base)
	res.add_nodes, res.remove_nodes = named(res.add), named(res.remove)
	local about = {}
	for _, n in ipairs(res.add_nodes) do about[n.id] = n.conditions; if shaky(n.conditions) then res.uncertain[#res.uncertain + 1] = n.id end end
	res.points_left, res.unequipped = math.max(0, points + #final.removed - #final.added), final.unequipped
	-- Steps: each notable with the way to it, the most per point first
	spec = build.spec
	local gone, open, todo, took = {}, {}, {}, {}
	for _, id in ipairs(final.removed) do gone[spec.nodes[id]] = true end
	for _, id in ipairs(final.added) do open[id] = true; todo[#todo + 1] = spec.nodes[id] end
	local calc = build.calcsTab:GetMiscCalculator()
	local function way(target)
		local prev, edge = { [target] = false }, { target }
		while #edge > 0 do
			local nxt = {}
			for _, n in ipairs(edge) do
				for _, o in ipairs(n.linked) do
					if (o.alloc and not gone[o]) or took[o] then local out = {}; while n do out[#out + 1] = n; n = prev[n] end return out end
					if open[o.id] and prev[o] == nil then prev[o] = n; nxt[#nxt + 1] = o end
				end
			end
			edge = nxt
		end
	end
	res.steps = array({})
	local now = score(#final.removed > 0 and calc({ removeNodes = gone }) or base)
	for pass = 1, 2 do
		while true do
			local best
			for _, n in ipairs(todo) do
				if not took[n] and (pass == 2 or n.type ~= "Normal") then
					local path = way(n)
					if path then
						local all = {}
						for k in pairs(took) do all[k] = true end
						for _, p in ipairs(path) do all[p] = true end
						local out = calc({ addNodes = all, removeNodes = gone })
						local v = (score(out) - now) / #path
						if not best or v > best.v then best = { n = n, v = v, path = path, out = out } end
					end
				end
			end
			if not best then break end
			for _, p in ipairs(best.path) do took[p] = true end
			now = score(best.out)
			local rests, told = array({}), {}
			for _, p in ipairs(best.path) do for _, c in ipairs(about[p.id] or {}) do if not told[c.text] then told[c.text] = true; rests[#rests + 1] = c end end end
			res.steps[#res.steps + 1] = { id = best.n.id, name = best.n.dn, points = #best.path, stats = clean(table.concat(best.n.sd or {}, "; ")), conditions = rests }
		end
	end
	return res
end

-- ---------- gems
local function group(i) return build.skillsTab.socketGroupList[tonumber(i) or -1] or fail("There is no skill group " .. tostring(i)) end
local function gemName(g) return g.gemData and g.gemData.name or g.nameSpec or "" end
local function effect(g) return g.gemData and g.gemData.grantedEffect or g.grantedEffect end
local function about(ge) return type(ge.description) == "string" and clean(ge.description) or nil end
-- The mods a gem brings to the skill it is in
local function modsOf(gem)
	local mods = new("ModList"):ModList()
	pcall(build.calcsTab.calcs.mergeSkillInstanceMods, build.calcsTab.mainEnv, mods, { grantedEffect = effect(gem), level = gem.level or 1, quality = gem.quality or 0, srcInstance = gem, gemData = gem.gemData })
	return mods
end
local function newGem(gd, level, quality)
	return { nameSpec = gd.name, gemId = gd.id, skillId = gd.grantedEffectId, gemData = gd, level = level or build.skillsTab:ProcessGemLevel(gd), quality = quality or 0, count = 1,
		enabled = true, enableGlobal1 = true, enableGlobal2 = true, corrupted = false, corruptLevel = 0 }
end
local function findGem(gem, support)
	for _, gd in pairs(build.data.gems) do
		local ge = gd.grantedEffect
		if ge and gd.name:lower() == tostring(gem):lower() and (ge.support or false) == support and not ge.fromItem and not ge.fromTree then return gd end
	end
	fail("There is no " .. (support and "support" or "skill") .. " gem named " .. tostring(gem))
end
local function supports(g)
	local c = 0
	for _, gem in ipairs(g.gemList) do local ge = effect(gem); if ge and ge.support then c = c + 1 end end
	return c
end
-- Why there is no room for one more; nil when there is
function squire.full(g)
	if g == squire.group() then return #g.gemList - 1 >= squire.sockets() and "he Squire has only " .. squire.sockets() .. " sockets, for his skills and their supports: replace one" or nil end
	return supports(g) >= 5 and "his skill already has 5 supports: replace one" or nil
end
-- The gem to add to a group: a support, or for the Squire also a skill
function squire.gem(g, a)
	local ok, gd = pcall(findGem, a.add, true)
	if not ok then
		if g ~= squire.group() then error(gd, 0) end
		gd = findGem(a.add, false)
		if not squire.can_use(gd.grantedEffect) then fail("The Squire can only use Melee Attacks, Warcries and Marks") end
		for i, x in ipairs(g.gemList) do if i ~= a.index and gemName(x) == gd.name then fail("The Squire already has " .. gd.name) end end
	end
	local new = newGem(gd, a.level, a.quality)
	-- The highest level he can use, being below the player's
	if not ok and not a.level then for n = new.level, 1, -1 do new.level = n; if gd.grantedEffect.levels[n].levelRequirement <= math.max(1, build.characterLevel - 1) then break end end end
	return new
end
-- For the Squire's group also what fits one of his skills
function squire.supports(ge, s)
	if calcLib.canGrantedEffectSupportActiveSkill(ge, s) then return true end
	for _, his in ipairs(s.studioGems and s.minion.activeSkillList or {}) do if calcLib.canGrantedEffectSupportActiveSkill(ge, his) then return true end end
	return false
end
local function isGranted(g, gem) return gem and not (effect(gem) or {}).support and (g ~= squire.group() or effect(gem).id == squire.id) end
local function describeGroups()
	local out = array({})
	for i, g in ipairs(build.skillsTab.socketGroupList) do
		local gems = array({})
		for k, gem in ipairs(g.gemList) do
			local ge = effect(gem) or {}
			-- PoB's group for the Thorns of the build holds a gem without a name
			gems[k] = { name = gemName(gem) ~= "" and gemName(gem) or clean(g.displayLabel or g.label or g.source or ""), level = gem.level, quality = gem.quality, enabled = gem.enabled ~= false, support = ge.support or false, lineage = ge.isLineage or nil, color = ge.color, text = about(ge) }
		end
		out[i] = { label = clean(g.displayLabel or g.label), enabled = g.enabled ~= false, source = g.source and true or nil, gems = gems, sets = array({}) }
		for set = 1, setCount() do if g["set" .. set] ~= false then table.insert(out[i].sets, set) end end
	end
	return out
end

-- What the game does not let a player socket.
-- A Lineage support goes into one skill, and into more with an item that says so (Solus Ipse): PoB sums that up itself
local function lineageAllowed()
	local env = build.calcsTab.mainEnv
	return env and env.modDB:Sum("BASE", nil, "MaxLineageCount") or 1
end
local function holders(name, but)
	local out = array({})
	for k, g in ipairs(build.skillsTab.socketGroupList) do
		if k ~= but then for i, x in ipairs(g.gemList) do if gemName(x) == name and (effect(x) or {}).support then out[#out + 1] = { group = k, skill = label(k), index = i }; break end end end
	end
	return out
end
local function sameCategory(a, b)
	if a.plusVersionOf == b.id or b.plusVersionOf == a.id then return true end
	for _, x in ipairs(a.gemFamily or {}) do for _, y in ipairs(b.gemFamily or {}) do if x == y then return true end end end
	return false
end
-- Why a support cannot go into place "at" of group i; empty when it can. What it takes the place of does not count
local function blockers(gem, g, i, at)
	local out, ge = array({}), effect(gem) or {}
	if not ge.support then return out end
	for k, x in ipairs(g.gemList) do
		local other = effect(x)
		if k ~= at and x ~= gem and other and other.support then
			if gemName(x) == gemName(gem) then out[#out + 1] = { kind = "same_gem", text = gemName(gem) .. " is already in this skill", index = k }
			elseif sameCategory(ge, other) then out[#out + 1] = { kind = "same_category", text = gemName(gem) .. " is of the same category as " .. gemName(x) .. ", which is in this skill: one skill takes one of them", index = k, gem = gemName(x) } end
		end
	end
	if ge.isLineage then
		local used, names = holders(gemName(gem), i), {}
		if #used >= lineageAllowed() then
			for k, u in ipairs(used) do names[k] = u.skill end
			out[#out + 1] = { kind = "lineage_used", text = gemName(gem) .. " is a Lineage support already used in " .. table.concat(names, ", "), used_in = used, allowed = lineageAllowed() }
		end
	end
	return out
end
-- The same limits, broken by the build as it is
local function gemConflicts()
	local out, seen = array({}), {}
	for i, g in ipairs(build.skillsTab.socketGroupList) do
		for k, gem in ipairs(g.gemList) do
			local ge, n = effect(gem) or {}, gemName(gem)
			if ge.support and ge.isLineage and not seen[n] then
				seen[n] = true
				local used = holders(n)
				if #used > lineageAllowed() then out[#out + 1] = { kind = "lineage_over", name = n, allowed = lineageAllowed(), used_in = used } end
			end
			for j = k + 1, ge.support and #g.gemList or 0 do
				local other = effect(g.gemList[j])
				if other and other.support and (gemName(g.gemList[j]) == n or sameCategory(ge, other)) then
					out[#out + 1] = { kind = "same_category", name = n, with = gemName(g.gemList[j]), allowed = 1, used_in = array({ { group = i, skill = label(i), index = k }, { group = i, skill = label(i), index = j } }) }
				end
			end
		end
	end
	return out
end

function M.gem_names(a)
	need()
	local out, seen = array({}), {}
	for _, gd in pairs(build.data.gems) do
		local ge = gd.grantedEffect
		if ge and not ge.support and not ge.fromItem and not ge.fromTree and not ge.hideFromSideBar and not seen[gd.name] and (not (a and a.squire) or squire.can_use(ge)) then seen[gd.name] = true; out[#out + 1] = gd.name end
	end
	table.sort(out)
	return out
end

-- One change to a skill group; without a group: a new skill
function M.gem(a)
	return change(function()
		local list = build.skillsTab.socketGroupList
		if not a.group then
			local g = { label = "", enabled = true, gemList = { newGem(findGem(a.add, false), a.level, a.quality) } }
			list[#list + 1] = g
			build.skillsTab:ProcessSocketGroup(g)
			if #list == 1 or a.main then build.mainSocketGroup = #list end
			return
		end
		local g = group(a.group)
		if a.weapon_set then
			if a.weapon_set < 0 or a.weapon_set > 3 then fail("weapon_set is 1, 2 or 3, or 0 for every set") end
			for set = 1, 3 do g["set" .. set] = a.weapon_set == 0 or a.weapon_set == set end
			build.skillsTab:ProcessSocketGroup(g)
			recalc()
			-- PoB takes a set away again when its weapons cannot use the skill
			if a.weapon_set > 0 and g["set" .. a.weapon_set] == false or build.skillsTab:GetSocketGroupWeaponSet(g) ~= a.weapon_set and a.weapon_set > 0 then fail("This skill cannot be used with the weapons of set " .. a.weapon_set) end
			return
		end
		if a.count then
			if a.count < 1 or a.count > 50 then fail("count is 1 to 50") end
			local skill
			for _, x in ipairs(g.gemList) do if not (effect(x) or {}).support then skill = skill or x end end
			if g.source then g.groupCount = a.count elseif skill then skill.count = a.count else fail("This group has no skill") end
			return
		end
		local gem = a.index and (g.gemList[a.index] or fail("There is no gem " .. a.index .. " in this group"))
		local isSkill = isGranted(g, gem)
		if g.source and isSkill and (a.add or a.remove or a.level or a.quality) then fail("An item grants this skill: only its supports can be changed") end
		if g.source and not effect(g.gemList[1] or {}) then fail("This group has no skill to support") end
		if a.add then
			if isSkill then fail("Gem " .. a.index .. " is the skill itself: a support cannot take its place") end
			local new = squire.gem(g, a)
			local stop, full = blockers(new, g, a.group, a.index or #g.gemList + 1)[1], not gem and squire.full(g)
			if full then
				fail(stop and stop.kind ~= "same_gem" and stop.text .. ". And t" .. full or "T" .. full)
			end
			if stop then fail(stop.text) end
			if gem then g.gemList[a.index] = new else g.gemList[#g.gemList + 1] = new end
		elseif a.remove then
			if not gem then fail("Give the index of the gem to remove") end
			if (effect(gem) or {}).support or #g.gemList - supports(g) > 1 then table.remove(g.gemList, a.index)
			else
				table.remove(list, a.group)
				if build.mainSocketGroup > a.group then build.mainSocketGroup = build.mainSocketGroup - 1 end
				build.mainSocketGroup = math.max(1, math.min(build.mainSocketGroup, #list))
				return
			end
		elseif gem then
			if a.level then gem.level = math.max(1, math.min(40, math.floor(a.level))) end
			if a.quality then gem.quality = math.max(0, math.min(100, math.floor(a.quality))) end
			if a.enabled ~= nil then gem.enabled = a.enabled end
		elseif a.enabled ~= nil then g.enabled = a.enabled -- the whole group
		else fail("Say what to change: add, remove, level, quality or enabled") end
		build.skillsTab:ProcessSocketGroup(g)
	end)
end

-- What the DPS of a support leaves out: the conditions PoB counts it under, what it uses up, and what PoB does not count
local SPOKEN = { ArmourFullyBroken = "Fully Broken Armour", ArmourBroken = "Broken Armour", LowLife = "Low Life", FullLife = "Full Life", HeavyStunned = "Heavy Stun" }
local function spoken(var) return SPOKEN[var] or (var:gsub("(%l)(%u)", "%1 %2")) end
local function gemLines(gem)
	local out = {}
	for _, set in ipairs((effect(gem) or {}).statSets or {}) do
		local ok, lines = pcall(function() return (build.data.describeStats(calcLib.buildSkillInstanceStats(gem, effect(gem), set), set.statDescriptionScope)) end)
		for _, l in ipairs(ok and lines or {}) do out[#out + 1] = clean(l) end
	end
	return out
end
-- One block, for these are used nowhere else and Lua takes no more than 200 locals in a file
do
local function warnings(gem, g)
	local ge, env, out, seen = effect(gem), build.calcsTab.mainEnv, array({}), {}
	local function add(kind, text, on) if not seen[kind .. text] then seen[kind .. text] = true; out[#out + 1] = { kind = kind, text = text, on = on } end end
	for _, m in ipairs(modsOf(gem)) do
		for _, tag in ipairs(m) do
			local enemy, vars = tag.actor == "enemy", tag.varList or { tag.var }
			if tag.type == "Condition" or tag.type == "ActorCondition" then
				local on = false
				for _, var in ipairs(vars) do on = on or (enemy and env.enemyDB or env.modDB):Flag(nil, "Condition:" .. var) or false end
				if tag.neg then on = not on end
				local names = {}
				for i, var in ipairs(vars) do names[i] = spoken(var) end
				if #names > 0 then add("needs", (enemy and "the enemy: " or "you: ") .. (tag.neg and "not " or "") .. table.concat(names, " or "), on) end
			elseif (tag.type == "Multiplier" or tag.type == "MultiplierThreshold") and tag.var then
				add("needs", (enemy and "the enemy: " or "you: ") .. spoken(tag.var) .. (tag.threshold and " " .. tag.threshold .. " or more" or ""), (enemy and env.enemyDB or env.modDB):Sum("BASE", nil, "Multiplier:" .. tag.var) > 0)
			elseif tag.type == "DistanceRamp" then add("needs", "distance to the enemy") end
		end
	end
	-- "can only be used after you have moved a certain distance": PoB counts such a skill as used all the time
	local when = clean(ge.description):match("[Ss]upported Skills (can only be used [^.,]+)") or clean(ge.description):match("[Ss]upported Skills (cannot be used un[^.,]+)")
	if when then add("usage_condition", "The skill " .. when .. ": PoB counts it as used without a pause") end
	local lines = gemLines(gem)
	for _, l in ipairs(lines) do
		if l:find("[Cc]onsume") and not l:lower():find("not to? ?consume") then
			add("consumes", l)
			local armour = l:find("Broken Armour") and env.enemyDB:Flag(nil, "Condition:ArmourFullyBroken")
			if armour then add("conflict", "It uses up Fully Broken Armour, but the config counts the enemy's Armour as broken all the time: this DPS is too high unless Armour is broken again before each hit") end
		end
		if l:find("[Cc]annot Break Armour") then
			for _, other in ipairs(g.gemList) do
				if other ~= gem and other.enabled ~= false and effect(other) and tostring(effect(other).description):find("Break Armour") then add("conflict", "The skill can no longer break Armour itself, which " .. gemName(other) .. " is there for") end
			end
		end
	end
	-- Skills that a Heavy Stun sets off: PoB counts none of those extra uses
	local text = tostring(ge.description) .. table.concat(lines, " ")
	if text:find("[Ss]tun") and not text:find("[Cc]annot be [%a ]*[Ss]tun") then
		for _, other in ipairs(build.skillsTab.socketGroupList) do
			for _, x in ipairs(other.gemList) do
				local d = effect(x) and not effect(x).support and type(effect(x).description) == "string" and clean(effect(x).description) or ""
				if d:find("[Tt]rigger[^.]*Heavy Stun") then add("not_counted", "Heavy Stun sets off " .. gemName(x) .. ", which PoB does not count in DPS") end
			end
		end
	end
	return out
end

-- With a mode, the mods of one gem that depend on something are left out ("unmet"), or count whatever the config says ("met")
local condMode
local DEPENDS = { Condition = true, ActorCondition = true, MultiplierThreshold = true, Multiplier = true, DistanceRamp = true }
local function depends(m) for _, tag in ipairs(m) do if DEPENDS[tag.type] and (tag.type ~= "Multiplier" or tag.var) then return true end end end
local function fresh()
	local calcs = build.calcsTab.calcs
	if not calcs.studioModes then
		calcs.studioModes = true
		local merge = calcs.mergeSkillInstanceMods
		function calcs.mergeSkillInstanceMods(env, list, skill, ...)
			local had = #list
			merge(env, list, skill, ...)
			if not condMode or skill.grantedEffect ~= condMode.effect then return end
			for i = #list, had + 1, -1 do
				local m = list[i]
				if depends(m) then
					if condMode.mode == "unmet" then table.remove(list, i)
					else
						local copy = {}
						for k, v in pairs(m) do if type(k) ~= "number" then copy[k] = v end end
						for _, tag in ipairs(m) do if tag.type ~= "Condition" and tag.type ~= "ActorCondition" and tag.type ~= "MultiplierThreshold" then copy[#copy + 1] = tag end end
						list[i] = copy
					end
				end
			end
		end
	end
	if not calcs.studioStrikes then
		calcs.studioStrikes = true
		local offence = calcs.offence
		-- PoB gives a boosted strike's extra targets to every strike; only one strike in each interval has them
		function calcs.offence(env, actor, skill, ...)
			local res = { offence(env, actor, skill, ...) }
			local o, list = actor.output, skill and skill.skillModList
			if o and list and o.StrikeTargets and o.AncestralCallUptimeRatio and not list:Flag(skill.skillCfg, "MaxBoostedUptimeRatio") then
				local boosted = 0
				for _, row in ipairs(list:Tabulate("BASE", skill.skillCfg, "AdditionalStrikeTarget")) do
					for _, tag in ipairs(row.mod) do if tag.var == "AncestrallyBoosted" then boosted = boosted + row.value; break end end
				end
				o.StudioTargets = o.StrikeTargets - boosted * (1 - o.AncestralCallUptimeRatio / 100)
			end
			return unpack(res)
		end
	end
	return calcs.getMiscCalculator(build)
end
-- How often one use hits the same enemy: the strikes of one use, or the ticks of something that stays
local function hitsPerUse(o)
	if (o.AverageBurstHits or 1) > 1 then return math.floor(o.AverageBurstHits + 0.5) end
	local rate, speed = o.HitSpeed, o.Speed
	if rate and o.Duration and speed and math.abs(rate - speed) > 0.01 then return math.max(1, math.floor(rate * o.Duration + 0.5)) end
	return 1
end
-- The config option behind a state of the enemy that a hit can use up
local USED_UP = { ArmourFullyBroken = "conditionEnemyArmourBroken", Frozen = "conditionEnemyFrozen" }
local usesUp = {}
local function usedUp(gem)
	local ge = effect(gem)
	if not ge or not ge.support then return end
	if usesUp[ge] == nil then
		usesUp[ge] = false
		local eats = false
		for _, l in ipairs(gemLines(gem)) do eats = eats or l:find("[Cc]onsume") and not l:lower():find("not to? ?consume") end
		if eats then
			for _, m in ipairs(modsOf(gem)) do for _, tag in ipairs(m) do if tag.type == "ActorCondition" and tag.actor == "enemy" and USED_UP[tag.var or ""] then usesUp[ge] = tag.var end end end
		end
	end
	return usesUp[ge] or nil
end
-- DPS over all the hits of one use, when a support of the group uses up a state of the enemy: the first hit finds it, the later ones do not
-- (a full calculation: the fast one keeps the enemy as it was)
local function expected(calc, g, out)
	local dps, hits, var = out.CombinedDPS or 0, hitsPerUse(out), nil
	for _, gem in ipairs(g.gemList) do if gem.enabled ~= false then var = var or usedUp(gem) end end
	local tab, id = build.configTab, USED_UP[var or ""]
	if not id or hits <= 1 or not tab.input[id] then return dps, hits, var end
	local was = tab.input[id]
	tab.input[id] = false
	tab:BuildModList()
	local fine, later = pcall(calc, {}, false)
	tab.input[id] = was
	tab:BuildModList()
	if not fine or not later then return dps, hits, var end
	return (dps + (hits - 1) * (later.CombinedDPS or 0)) / hits, hits, var
end
local function firstHitOnly(w, var, hits)
	if var and hits > 1 then
		for i = #w, 1, -1 do if w[i].kind == "conflict" and w[i].text:find("^It uses up") then table.remove(w, i) end end
		w[#w + 1] = { kind = "conflict", text = "It uses up " .. spoken(var) .. ": only the first of " .. hits .. " hits of one use has it" }
	end
	return w
end
-- Runs f with a skill group as the main one and its gems free to change; everything is put back
local function asMain(i, f)
	local g, main = group(i), build.mainSocketGroup
	local list = {}
	for k, gem in ipairs(g.gemList) do list[k] = gem end
	build.mainSocketGroup = i
	local ok, res = pcall(f, g, main)
	build.mainSocketGroup, condMode, askedSet = main, nil, nil
	for k = #g.gemList, 1, -1 do g.gemList[k] = nil end
	for k, gem in ipairs(list) do g.gemList[k] = gem end
	build.skillsTab:ProcessSocketGroup(g)
	recalc()
	if not ok then error(res, 0) end
	return res
end
-- What every weapon set lacks: attributes gear and gems ask for, and Spirit
local function lacking(calc)
	local out = {}
	for set = 1, setCount() do
		askedSet = set
		local fine, o = pcall(calc, { weaponSet = set })
		out[set] = {}
		if fine and o then
			for _, k in ipairs({ "Str", "Dex", "Int" }) do out[set][k] = math.max(0, (o["Req" .. k] or 0) - (o[k] or 0)) end
			out[set].Spirit = math.max(0, -(o.SpiritUnreserved or 0))
		end
	end
	askedSet = nil
	return out
end
local function lacksMore(now, was)
	local out = array({})
	for set = 1, setCount() do
		local miss = array({})
		for _, k in ipairs({ "Str", "Dex", "Int", "Spirit" }) do
			if (now[set][k] or 0) > (was[set][k] or 0) then miss[#miss + 1] = { what = k, short = num(now[set][k]) } end
		end
		out[set] = { set = set, missing = miss }
	end
	return out
end
local function allWarnings(gem, g, i)
	local w = warnings(gem, g)
	for _, b in ipairs(blockers(gem, g, i)) do if b.kind == "lineage_used" then table.insert(w, 1, { kind = b.kind, text = b.text, group = b.used_in[1].group }) end end
	return w
end
-- The gem's place in the group must hold the gem already. met and unmet: the skill's DPS with the gem's own conditions all true, and all false
local function bothWays(calc, gem, dps)
	local names, any = array({}), false
	for _, w in ipairs(warnings(gem, { gemList = {} })) do if w.kind == "needs" then names[#names + 1] = w.text end end
	for _, m in ipairs(modsOf(gem)) do any = any or depends(m) end
	if not any then return { met = dps, unmet = dps, conditions = names } end
	local out = { conditions = names }
	for _, mode in ipairs({ "met", "unmet" }) do
		condMode = { effect = effect(gem), mode = mode }
		local fine, o = pcall(calc, {}, false)
		condMode = nil
		out[mode] = fine and num(o.CombinedDPS or 0) or dps
	end
	return out
end
-- Clearing a map: damage times the area and the enemies one use reaches. Only for comparing supports of one skill
local function reached(o)
	return math.max(1, o.ProjectileCount or 1) * (1 + (tonumber(o.ChainMax) or 0) + (tonumber(o.PierceCount) or 0)) * math.max(1, o.StudioTargets or o.StrikeTargets or 1)
end
local function worthOf(o, mode, dps)
	local r = o.AreaOfEffectRadiusMetres or 0
	return (dps or o.CombinedDPS or 0) * (mode == "farm" and (r > 0 and r * r or 1) * reached(o) or 1)
end
local MODES = { boss = true, farm = true }

-- Every support that fits the group, by what it does to that skill
local function suggestFor(a)
	local at0, mode = a.group or build.mainSocketGroup, a.mode or "boss"
	if not MODES[mode] then fail("mode is boss or farm") end
	return asMain(at0, function(g, was)
		local active = g.displaySkillList or {}
		if #active == 0 then fail("This group has no skill to support") end
		local replace = a.replace and (g.gemList[a.replace] or fail("There is no gem " .. a.replace .. " in this group"))
		if replace and not (effect(replace) or {}).support then fail("Only a support can be replaced") end
		local calc, o = fresh()
		local note
		if (o.CombinedDPS or 0) <= 0 then
			build.mainSocketGroup = was
			calc, o = fresh()
			note = "This skill does no damage itself: measured by the main skill's DPS"
			if (o.CombinedDPS or 0) <= 0 then fail("PoB computes no damage for this skill or the main skill") end
		end
		local baseDPS, baseHits, baseUses = expected(calc, g, o)
		local base, baseWorth, lacks = pick(o), worthOf(o, mode, baseDPS), lacking(calc)
		base.Targets = num(reached(o))
		local inside, cands, held = {}, {}, {}
		for _, gem in ipairs(g.gemList) do inside[gemName(gem)] = true end
		for _, gd in pairs(build.data.gems) do
			local ge = gd.grantedEffect
			if ge and ge.support and not ge.fromItem and not ge.fromTree and not ge.legacy and not inside[gd.name] then
				for _, s in ipairs(active) do if squire.supports(ge, s) then inside[gd.name] = true; cands[#cands + 1] = gd; break end end
			end
		end
		table.sort(cands, function(x, y) return x.name < y.name end)
		local at = a.replace or #g.gemList + 1
		local function with(gem, f)
			local old = g.gemList[at]
			g.gemList[at] = gem
			local fine, out = pcall(f)
			g.gemList[at] = old
			return fine and out or nil
		end
		local fast, ranked, uncounted = { nodeAlloc = true, requirementsItems = true, requirementsGems = true, skipEHP = true }, {}, array({})
		local wasted = array({})
		-- What may not be socketed is measured too, but kept apart
		for i = #cands, 1, -1 do
			local gem = newGem(cands[i])
			local why = blockers(gem, g, at0, at)
			if #why > 0 then held[#held + 1] = { gd = cands[i], gem = gem, why = why }; table.remove(cands, i) end
		end
		for _, gd in ipairs(cands) do
			local gem = newGem(gd)
			local dps, hits
			local out = with(gem, function()
				local out = calc({}, false, fast)
				dps, hits = expected(calc, g, out)
				return out
			end)
			if out then
				local worth = worthOf(out, mode, dps)
				ranked[#ranked + 1] = { gd = gd, worth = worth }
				if usedUp(gem) and dps < (out.CombinedDPS or 0) * 0.999 and worthOf(out, mode) > baseWorth * 1.0005 then
					wasted[#wasted + 1] = { name = gd.name, color = gd.grantedEffect.color, lineage = gd.grantedEffect.isLineage or nil, dps = num(out.CombinedDPS or 0), expected = num(dps), hits = hits, warnings = firstHitOnly(allWarnings(gem, g, at0), usedUp(gem), hits), text = about(gd.grantedEffect) }
				end
				-- Good for something in this build that PoB gives no number for
				if math.abs(worthOf(out, mode) / baseWorth - 1) < 0.0005 then
					local w = allWarnings(gem, g, at0)
					for _, x in ipairs(w) do if x.kind == "not_counted" then uncounted[#uncounted + 1] = { name = gd.name, color = gd.grantedEffect.color, lineage = gd.grantedEffect.isLineage or nil, warnings = w, text = about(gd.grantedEffect) }; break end end
				end
			end
		end
		table.sort(ranked, function(x, y) if x.worth ~= y.worth then return x.worth > y.worth end return x.gd.name < y.gd.name end)
		local rows = array({})
		for i = 1, math.min(16, #ranked) do
			local gd = ranked[i].gd
			local gem, ge = newGem(gd), gd.grantedEffect
			with(gem, function()
				local out = calc({}, false)
				local dps, hits, var = expected(calc, g, out)
				local worth = worthOf(out, mode, dps)
				if worth <= baseWorth * 1.0005 then return end
				local p, both = pick(out), bothWays(calc, gem, num(out.CombinedDPS or 0))
				p.Targets = num(reached(out))
				rows[#rows + 1] = { name = gd.name, dps = p.CombinedDPS, ehp = p.TotalEHP, mana = num((out.ManaCost or 0) - (o.ManaCost or 0)), color = ge.color, lineage = ge.isLineage or nil, worse = broken(p, base), runs_out = M.describe.runs_out(p, base), text = about(ge),
					value = num((worth / baseWorth - 1) * 100), expected = num(dps), hits = hits, met = both.met, unmet = both.unmet, conditions = both.conditions, stats = p, warnings = firstHitOnly(allWarnings(gem, g, at0), usedUp(gem), hits), weapon_sets = lacksMore(lacking(calc), lacks) }
			end)
		end
		table.sort(rows, function(x, y) if x.value ~= y.value then return x.value > y.value end return x.name < y.name end)
		for _, x in ipairs(rows) do for i = #wasted, 1, -1 do if wasted[i].name == x.name then table.remove(wasted, i) end end end
		local blocked = array({})
		-- The best place for it: the empty one, or that of the support it does best without
		local function best(gem, places)
			local top
			for _, k in ipairs(places) do
				local old = g.gemList[k]
				g.gemList[k] = gem
				local fine, out = pcall(calc, {}, false)
				local dps = fine and expected(calc, g, out) or 0
				g.gemList[k] = old
				if fine and (not top or worthOf(out, mode, dps) > top.worth) then top = { index = k, worth = worthOf(out, mode, dps), dps = num(out.CombinedDPS or 0), expected = num(dps), instead_of = old and gemName(old) or nil } end
			end
			return top
		end
		for _, h in ipairs(held) do
			local why, ge, places, bars = h.why[1], h.gd.grantedEffect, {}, 0
			-- Barred by its category it can only take that one's place, whatever place was asked for; barred by two, none
			for _, w in ipairs(h.why) do if w.kind == "lineage_used" then why = w else bars = bars + 1; places[1] = w.index end end
			if bars == 0 then
				if a.replace then places[1] = a.replace end
				if #places == 0 and not squire.full(g) then places[1] = #g.gemList + 1 end
				if #places == 0 then for k, x in ipairs(g.gemList) do if (effect(x) or {}).support then places[#places + 1] = k end end end
			end
			local top = best(h.gem, places)
			local value = top and num((top.worth / baseWorth - 1) * 100) or 0
			-- A move is one gem out and in here: not when more skills than one must give it up, nor when its category bars it as well
			local movable = why.kind == "lineage_used" and value > 0.05 and #why.used_in == why.allowed and (not a.replace or top.index == a.replace)
			for _, w in ipairs(movable and blockers(h.gem, g, at0, top.index) or {}) do movable = movable and w.kind == "lineage_used" end
			if why.kind == "lineage_used" or value > 0.05 and bars == 1 then
				blocked[#blocked + 1] = { name = h.gd.name, kind = why.kind, why = why.text, used_in = why.used_in, allowed = why.allowed, index = why.kind == "same_category" and why.index or nil, instead_of = why.kind == "same_category" and top.instead_of or nil, value = value, dps = top and top.dps, color = ge.color, lineage = ge.isLineage or nil, text = about(ge),
					move = movable and { to = { group = at0, skill = label(at0), before = base.CombinedDPS, after = top.dps, index = g.gemList[top.index] and top.index or nil, instead_of = top.instead_of } } or nil }
			end
		end
		table.sort(blocked, function(x, y) if x.value ~= y.value then return x.value > y.value end return x.name < y.name end)
		local current = array({})
		for i = #g.gemList, 1, -1 do
			local gem = g.gemList[i]
			if (effect(gem) or {}).support and gem.enabled ~= false then
				local both = bothWays(calc, gem, base.CombinedDPS)
				table.remove(g.gemList, i)
				local fine, out = pcall(calc, {}, false)
				local without = fine and expected(calc, g, out) or 0
				table.insert(g.gemList, i, gem)
				if fine then
					local p, counted = pick(out), false
					for _, k in ipairs({ "CombinedDPS", "TotalEHP", "AreaOfEffectRadiusMetres", "Duration", "HitRate", "Life", "Mana", "SpiritUnreserved", "CritChance" }) do counted = counted or math.abs((p[k] or 0) - (base[k] or 0)) > 0.005 end
					local w = firstHitOnly(allWarnings(gem, g, at0), usedUp(gem), baseHits)
					if not counted then
						local said = false
						for _, x in ipairs(w) do said = said or x.kind == "not_counted" end
						if not said then w[#w + 1] = { kind = "not_counted", text = "PoB changes no number for it: " .. (table.concat(gemLines(gem), "; "):gsub("^$", clean(effect(gem).description))) } end
					end
					table.insert(current, 1, { index = i, name = gemName(gem), loses = num((out.CombinedDPS or 0) - base.CombinedDPS), expected_gain = num(baseDPS - without), counted = counted, stats = p,
						met = num(both.met - (out.CombinedDPS or 0)), unmet = num(both.unmet - (out.CombinedDPS or 0)), conditions = both.conditions, warnings = w })
				end
			end
		end
		if #rows == 0 and not note then note = "None of the " .. #cands .. " supports that fit makes a number of this skill better in PoB" end
		return { group = at0, skill = label(at0), weapon_set = build.skillsTab:GetSocketGroupWeaponSet(g), mode = mode, replace = a.replace, dps = base.CombinedDPS, expected = num(baseDPS), hits = baseHits, stats = base, full = not a.replace and squire.full(g) ~= nil, tested = #cands + #held, results = rows, blocked = blocked, not_counted = uncounted, used_up = wasted, current = current, note = note, config = M.describe.config() }
	end)
end

-- What the skill that has a support loses when it goes to another one
local function without(group, index)
	return asMain(group, function(g)
		local _, o = fresh()
		local before = num(o.CombinedDPS or 0)
		table.remove(g.gemList, index)
		build.skillsTab:ProcessSocketGroup(g)
		_, o = fresh()
		return { group = group, skill = label(group), index = index, before = before, after = num(o.CombinedDPS or 0) }
	end)
end
function M.suggest_gems(a)
	need()
	local gone = {}
	local function one(args)
		local r = suggestFor(args)
		for _, b in ipairs(r.blocked) do
			if b.move then
				-- Of several skills that have it, the one that loses least
				for _, u in ipairs(b.used_in) do
					local key = u.group .. ":" .. u.index
					gone[key] = gone[key] or without(u.group, u.index)
					local f = gone[key]
					if not b.move.from or f.before - f.after < b.move.from.before - b.move.from.after then b.move.from = f end
				end
				b.move.total = num((b.move.to.after - b.move.to.before) + (b.move.from.after - b.move.from.before))
			end
		end
		return r
	end
	if not a.groups then return one(a) end
	if a.group or a.replace then fail("Give groups, or group with replace") end
	if #a.groups == 0 then fail("Give the skill groups to look at") end
	local out, seen, wanted = array({}), {}, {}
	for _, i in ipairs(a.groups) do
		if seen[i] then fail("Group " .. i .. " is given twice") end
		seen[i] = true
		out[#out + 1] = one({ group = i, mode = a.mode })
	end
	-- One gem is offered to one skill: where it does most
	for _, r in ipairs(out) do for _, x in ipairs(r.results) do if x.lineage then wanted[x.name] = wanted[x.name] or {}; table.insert(wanted[x.name], { r = r, x = x }) end end end
	for gem, list in pairs(wanted) do
		table.sort(list, function(p, q) if p.x.value ~= q.x.value then return p.x.value > q.x.value end return p.r.group < q.r.group end)
		local free, to = lineageAllowed() - #holders(gem), array({})
		for k = 1, math.min(free, #list) do to[k] = { group = list[k].r.group, skill = list[k].r.skill } end
		for k = math.max(free, 0) + 1, #list do
			local r, x, names = list[k].r, list[k].x, {}
			for n, t in ipairs(to) do names[n] = t.skill end
			for n = #r.results, 1, -1 do if r.results[n] == x then table.remove(r.results, n) end end
			table.insert(r.blocked, { name = gem, kind = "lineage_recommended", why = gem .. " is a Lineage support already recommended for " .. table.concat(names, ", "), used_in = to, allowed = lineageAllowed(), value = x.value, dps = x.dps, color = x.color, lineage = true, text = x.text })
		end
	end
	for _, r in ipairs(out) do table.sort(r.blocked, function(x, y) if x.value ~= y.value then return x.value > y.value end return x.name < y.name end) end
	return { groups = out, note = "Each list is measured with the other skills as they are" }
end

-- One gem change, computed without making it: the skill before and after
function M.try_gem(a)
	need()
	return asMain(a.group or build.mainSocketGroup, function(g)
		local i = a.group or build.mainSocketGroup
		local calc, o = fresh()
		local before, lacks, dps0 = pick(o), lacking(calc), expected(calc, g, o)
		before.Targets = num(reached(o))
		local at = a.index or #g.gemList + 1
		local old, gem = g.gemList[at], nil
		if a.index and not old then fail("There is no gem " .. a.index .. " in this group") end
		local blocked = array({})
		if a.add then
			if isGranted(g, old) then fail("Gem " .. a.index .. " is the skill itself: a support cannot take its place") end
			gem = squire.gem(g, a)
			blocked = blockers(gem, g, i, at)
			local full = not old and squire.full(g)
			if full then
				if #blocked == 0 or blocked[1].kind == "same_gem" then fail("T" .. full .. ", by its index") end
				blocked[#blocked + 1] = { kind = "full", text = "T" .. full }
			end
			local fits = not effect(gem).support
			for _, s in ipairs(g.displaySkillList or {}) do fits = fits or squire.supports(effect(gem), s) end
			if not fits then fail(gemName(gem) .. " cannot support this skill") end
		elseif old and (a.level or a.quality) then
			gem = copyTable(old, true)
			if a.level then gem.level = math.max(1, math.min(40, a.level)) end
			if a.quality then gem.quality = math.max(0, math.min(100, a.quality)) end
		else fail("Give add, or index with level or quality") end
		g.gemList[at] = gem
		build.skillsTab:ProcessSocketGroup(g) -- what the gem asks for follows its level
		calc, o = fresh()
		local after = pick(o)
		after.Targets = num(reached(o))
		local dps, hits, var = expected(calc, g, o)
		local both = bothWays(calc, gem, after.CombinedDPS or 0)
		return { group = i, skill = label(i), index = at, name = gemName(gem), allowed = #blocked == 0, blocked = blocked, instead_of = old and gemName(old) or nil, before = before, after = after, expected_before = num(dps0), expected = num(dps), hits = hits, met = both.met, unmet = both.unmet, conditions = both.conditions,
			worse = broken(after, before), warnings = (effect(gem) or {}).support and firstHitOnly(allWarnings(gem, g, i), usedUp(gem), hits) or array({}), weapon_sets = lacksMore(lacking(calc), lacks), config = M.describe.config() }
	end)
end
-- What one more level and 20% quality do, gem by gem
function M.gem_upgrades(a)
	need()
	return asMain(a.group or build.mainSocketGroup, function(g)
		local i = a.group or build.mainSocketGroup
		if g.source and g ~= squire.group() then fail("An item or passive grants this skill: its gem cannot be raised") end
		local _, o = fresh()
		local base, rows = pick(o), array({})
		for k, gem in ipairs(g.gemList) do
			local ge = effect(gem) or {}
			local function row(what, to)
				local copy = copyTable(gem, true)
				copy[what] = to
				g.gemList[k] = copy
				build.skillsTab:ProcessSocketGroup(g)
				local fine, _, out = pcall(fresh)
				g.gemList[k] = gem
				if not fine then return end
				local p = pick(out)
				rows[#rows + 1] = { index = k, name = gemName(gem), what = what, from = gem[what] or 0, to = to, dps = p.CombinedDPS or 0, ehp = p.TotalEHP or 0, stats = p, worse = broken(p, base), runs_out = M.describe.runs_out(p, base) }
			end
			if gem.enabled ~= false and ge.levels and ge.id ~= squire.id then
				if #ge.levels > 1 and (gem.level or 1) < #ge.levels then row("level", (gem.level or 1) + 1) end
				if not ge.support and (gem.quality or 0) < 20 then row("quality", 20) end
			end
		end
		table.sort(rows, function(x, y) if x.dps ~= y.dps then return x.dps > y.dps end if x.ehp ~= y.ehp then return x.ehp > y.ehp end return x.index < y.index end)
		return { group = i, skill = label(i), stats = base, results = rows, note = "A skill gem above level 20 needs corruption, or gear and passives that add levels" }
	end)
end
end

-- ---------- items
local function slots()
	local out = {}
	for _, s in ipairs(build.itemsTab.orderedSlots) do
		if (s.nodeId and build.spec.allocNodes[s.nodeId]) or (not s.nodeId and s:IsShown()) then out[#out + 1] = s end
	end
	return out
end
local function slotNamed(name)
	local his = squire.slot(name)
	if his then return his end
	for _, s in ipairs(slots()) do if s.slotName == name then return s end end
	fail(tostring(name):find("^Prospero's Coin") and "Prospero's Coins need the passive Prospero's Blade (Assassin)" or "There is no slot " .. tostring(name))
end
-- By name also the weapon slots of the sets not held now
local function slotCalled(name)
	local his = squire.slot(name)
	if his then return his end
	for _, s in ipairs(slots()) do if s.slotName == name then return s end end
	for _, s in ipairs(build.itemsTab.orderedSlots) do
		if s.slotName == name and s.weaponSet and s.weaponSet <= setCount() and name:find("^Weapon %d") and not name:find("Jewel") then return s end
	end
end
local function itemLines(item)
	local out = array({})
	for _, k in ipairs({ "enchantModLines", "runeModLines", "implicitModLines", "explicitModLines" }) do
		-- PoB keeps the lines of every version of a unique, and counts those of the chosen one
		for _, l in ipairs(item[k] or {}) do if l.line and item:CheckModLineVariant(l) then out[#out + 1] = clean(l.line) end end
	end
	return out
end
local function describeItem(s)
	local item = build.itemsTab.items[s.selItemId or 0]
	local out = { slot = s.slotName, label = s.nodeId and "Jewel" or s.slotName, name = item and clean(item.title or item.name) or nil, base = item and item.baseName or nil, type = item and item.type or nil, rarity = item and item.rarity or nil, lines = item and itemLines(item) or nil }
	if not item then return out end
	-- An imported item has its runes only as enchant lines, without their names
	out.sockets, out.runes, out.jewels, out.enchants = (item.itemSocketCount or 0) > 0 and item.itemSocketCount or nil, array({}), array({}), array({})
	for i = 1, item.itemSocketCount or 0 do local r = item.runes and item.runes[i]; if r and r ~= "None" then table.insert(out.runes, r) end end
	for _, l in ipairs(item.enchantModLines or {}) do table.insert(out.enchants, clean(l.line)) end
	out.bonded = M.describe.bonded(item)
	if #out.bonded == 0 then out.bonded = nil end
	if not s.nodeId then
		for i = 1, 6 do
			local socket = build.itemsTab.slots[s.slotName .. " Jewel Socket " .. i]
			if socket and build.itemsTab.items[socket.selItemId or 0] then table.insert(out.jewels, describeItem(socket)) end
		end
	end
	return out
end
local function describeItems()
	local out = array({})
	for _, s in ipairs(slots()) do out[#out + 1] = describeItem(s) end
	return out
end
-- The weapons of every set, also of those not held
local function describeWeapons()
	local out = array({})
	for _, s in ipairs(build.itemsTab.orderedSlots) do
		if s.weaponSet and s.weaponSet <= setCount() and s.slotName:find("^Weapon") and not s.slotName:find("Jewel") and build.itemsTab.items[s.selItemId or 0] then
			local item = describeItem(s)
			item.weapon_set = s.weaponSet
			out[#out + 1] = item
		end
	end
	return out
end
-- In the game one item can serve several weapon sets, but a code carries it in one: the off hands left empty beside
-- a weapon, with what another set holds there. Only told, since a hand may be empty on purpose
local function describeEmptyHands()
	local out, tab, held = array({}), build.itemsTab, {}
	for _, s in ipairs(tab.orderedSlots) do
		if s.weaponSet and s.weaponSet <= setCount() and s.slotName:find("^Weapon 2") and not s.slotName:find("Jewel") then held[#held + 1] = s end
	end
	for _, s in ipairs(held) do
		local main = tab.slots[(s.slotName:gsub("^Weapon 2", "Weapon 1"))]
		if not tab.items[s.selItemId or 0] and main and tab.items[main.selItemId or 0] then
			for _, from in ipairs(held) do
				local item = tab.items[from.selItemId or 0]
				if item and tab:IsItemValidForSlot(item, s.slotName) then out[#out + 1] = { slot = s.slotName, weapon_set = s.weaponSet, same_as = from.slotName, name = clean(item.title or item.name) }; break end
			end
		end
	end
	return out
end
-- ---------- affinities (Pale Sovereign's Demand): bonus n of one needs n equipped items with a mod of its tag
local function affinitiesOf(item)
	local out = {}
	for _, k in ipairs({ "implicitModLines", "explicitModLines" }) do
		for _, l in ipairs(item and item[k] or {}) do
			local key = item:CheckModLineVariant(l) and clean(l.line):lower():match("^grants (.+ affinity)$")
			local affinity = key and build.data.affinities[key]
			if affinity then out[#out + 1] = { name = (clean(l.line):gsub("^Grants ", "")), affinity = affinity, mods = l.modList or {} } end
		end
	end
	return out
end
-- The items that grant affinities, with the weapon set they need to be held in. with: an item tried in a slot
local function affinityItems(with)
	local out = {}
	for _, s in ipairs(build.itemsTab.orderedSlots) do
		if not s.nodeId or build.spec.allocNodes[s.nodeId] then
			local item = build.itemsTab.items[s.selItemId or 0]
			if with and with.slot == s.slotName then item = with.item end
			local list = affinitiesOf(item)
			if #list > 0 then out[#out + 1] = { slot = s.slotName, item = item, list = list, set = s.weaponSet or s.parentSlot and s.parentSlot.weaponSet } end
		end
	end
	return out
end
-- PoB's own count of the equipped items with a mod of each tag, for every weapon set
local function affinityCounts(with)
	local out = {}
	for set = 1, setCount() do
		askedSet = set
		local ok, env = pcall(build.calcsTab.calcs.initEnv, build, "CALCULATOR", { weaponSet = set, repSlotName = with and with.slot, repItem = with and with.item })
		askedSet = nil
		if not ok then error(env, 0) end
		out[set] = env.modDB
	end
	return out
end
local function describeAffinity(x, dbs, slot, item, heldIn)
	local var, now = "AffinityItem" .. x.affinity.tag, build.calcsTab.mainEnv.weaponSet
	local out = { slot = slot, item = item, name = x.name, tag = x.affinity.tag, counts = array({}), lines = array({}) }
	for set, db in ipairs(dbs) do out.counts[set] = { set = set, items = db:GetMultiplier(var) } end
	for i, text in ipairs(x.affinity) do
		if text ~= "" then
			-- PoB hangs a threshold on each mod it made of the line; a line it cannot read gives none
			local _, extra = modLib.parseMod(text)
			local line = { needs = i, text = text, status = "not_counted", active_sets = array({}) }
			for _, m in ipairs(extra and {} or x.mods) do
				for _, tag in ipairs(m) do
					if tag.type == "MultiplierThreshold" and tag.var == var and tag.threshold == i and line.status == "not_counted" then
						line.status = "inactive"
						for set, db in ipairs(dbs) do
							if (not heldIn or heldIn == set) and db:GetMultiplier(var) >= tag.threshold then
								table.insert(line.active_sets, set)
								if set == now then line.status = "active" end
							end
						end
						break
					end
				end
			end
			-- "inactive" is said of the weapon set the main skill uses
			out.lines[#out.lines + 1] = line
		end
	end
	return out
end
local function describeAffinities(with)
	local items, out = affinityItems(with), array({})
	if #items == 0 then return out end
	local dbs = affinityCounts(with)
	for _, it in ipairs(items) do for _, x in ipairs(it.list) do out[#out + 1] = describeAffinity(x, dbs, it.slot, clean(it.item.title or it.item.name), it.set) end end
	return out
end
-- Bonuses that work before and not after, with how many items there are then and how many they need
local function affinityLost(before, after)
	local on, count, out = {}, {}, array({})
	for _, a in ipairs(after) do
		for _, c in ipairs(a.counts) do count[a.tag .. c.set] = c.items end
		for _, l in ipairs(a.lines) do for _, set in ipairs(l.active_sets) do on[a.name .. l.needs .. ":" .. set] = true end end
	end
	for _, a in ipairs(before) do
		for _, l in ipairs(a.lines) do
			for _, set in ipairs(l.active_sets) do
				if not on[a.name .. l.needs .. ":" .. set] then out[#out + 1] = { text = l.text, affinity = a.name, tag = a.tag, set = set, needs = l.needs, items = count[a.tag .. set] or 0 }; on[a.name .. l.needs .. ":" .. set] = true end
			end
		end
	end
	table.sort(out, function(x, y) if x.set ~= y.set then return x.set < y.set end if x.affinity ~= y.affinity then return x.affinity < y.affinity end return x.needs < y.needs end)
	return out
end

-- "Grants Wildwood Empowerment Bonuses based on your Charms": which item says so, nil when none does
local function charmSource()
	local db = build.calcsTab.mainEnv and build.calcsTab.mainEnv.modDB
	local flag = db and db:Tabulate("FLAG", nil, "WildwoodEmpowermentsFromCharms")[1]
	if not flag then return end
	local id = tostring(flag.mod.source):match("^Item:(%-?%d+)")
	local item = id and build.itemsTab.items[tonumber(id)]
	return item and clean(item.title or item.name) or clean(tostring(flag.mod.source))
end
local function describeCharms()
	return { limit = build.calcsTab.mainOutput.CharmLimit or 0, from = charmSource() }
end
-- What a charm gives through that item; PoB cannot count every line
local function charmGrants(key)
	local out = array({})
	for _, line in ipairs(build.data.charmEmpowerments[key:lower()] or {}) do
		local mods, extra = modLib.parseMod(line)
		out[#out + 1] = { text = line, counted = mods ~= nil and #mods > 0 and not extra, config = M.describe.option_for(line) }
	end
	return out
end
local function describeSets()
	local out, tab = array({}), build.itemsTab
	for i, id in ipairs(tab.itemSetOrderList) do out[i] = { id = id, name = clean(tab.itemSets[id].title or "Default"), active = id == tab.activeItemSetId } end
	return out
end
-- PoB reads its unique items a few at a time, one part per drawn frame
local function uniqueList()
	for _ = 1, 2000 do if not main.uniqueDB.loading then break end runCallback("OnFrame") end
	return main.uniqueDB.list
end
local function readItem(a)
	local text = tostring(a.text or ""):gsub("\r", "")
	if a.unique then
		local found
		for key, u in pairs(uniqueList()) do if key:lower() == a.unique:lower() or (u.title or ""):lower() == a.unique:lower() then found = u end end
		if not found then fail("There is no unique item named " .. a.unique) end
		text = found:BuildRaw()
	end
	local ok, item = pcall(function() return new("Item"):Item(text) end)
	if not ok or not item or not item.base then fail("PoB cannot read this item. Copy it in game with Ctrl+C, in English") end
	item:BuildModList()
	return item, fillTags(item)
end
local function fits(item, only)
	local out = {}
	local places = only and { slotCalled(only) } or slots()
	if only == "Squire" then for i, k in ipairs(squire.slots) do places[i] = squire.slot("Squire " .. k) end end
	for _, s in ipairs(places) do
		if build.itemsTab:IsItemValidForSlot(item, s.slotName) then out[#out + 1] = s end
	end
	if #out == 0 and not only and item.base.type == "Prospero's Coin" then slotNamed("Prospero's Coin 1") end
	if #out == 0 then fail(only and "This item does not fit " .. only or "No slot of this build takes this item") end
	return out
end

function M.try_item(a)
	need()
	local item, unknown = readItem(a)
	local base = pick(build.calcsTab.mainOutput)
	local calc, rows, had = build.calcsTab:GetMiscCalculator(), array({}), describeAffinities()
	for _, s in ipairs(fits(item, a.slot)) do
		local old, after = build.itemsTab.items[s.selItemId or 0], pick(calc({ repSlotName = s.slotName, repItem = item }))
		rows[#rows + 1] = { slot = s.slotName, label = s.nodeId and "Jewel" or s.slotName, replaces = old and clean(old.title or old.name) or nil, after = after, worse = broken(after, base), runs_out = M.describe.runs_out(after, base), affinity_lost = affinityLost(had, #had > 0 and describeAffinities({ slot = s.slotName, item = item }) or had), rage_lost = M.describe.rage_lost(s.slotName, item) }
	end
	local names, measured = {}, {}
	for i, r in ipairs(rows) do names[i], measured[r.slot] = r.slot, r.after end
	local needs = M.describe.needs_config(item, names, measured)
	for _, r in ipairs(rows) do r.needs_config = needs[r.slot] end
	table.sort(rows, function(x, y) if x.after.CombinedDPS ~= y.after.CombinedDPS then return (x.after.CombinedDPS or 0) > (y.after.CombinedDPS or 0) end return (x.after.TotalEHP or 0) > (y.after.TotalEHP or 0) end)
	return { name = clean(item.title or item.name), base = item.baseName, rarity = item.rarity, lines = itemLines(item), untagged_lines = array(unknown), before = base, slots = rows, timeless = conqueror(item) and true or nil }
end
function M.equip_item(a)
	need()
	local at, unknown
	local had = describeAffinities()
	local state = change(function()
		local item
		if a.same_as then
			local from = slotCalled(a.same_as)
			item = from and build.itemsTab.items[from.selItemId or 0]
			if not item then fail(a.same_as .. " holds no item") end
			if not a.slot then fail("Give the slot to put it in, too") end
		else item, unknown = readItem(a) end
		local open = fits(item, a.slot)
		local s = open[1]
		-- An empty one first, but never a lone weapon in the other hand
		for _, o in ipairs(open) do if (o.selItemId or 0) == 0 and not o.slotName:find("^Weapon") then s = o; break end end
		at = s.slotName
		if not a.same_as then build.itemsTab:AddItem(item, true) end
		s:SetSelItemId(item.id)
		build.itemsTab:PopulateSlots()
	end)
	state.equipped, state.affinity_lost, state.untagged_lines = at, affinityLost(had, state.affinities), array(unknown or {})
	state.needs_config = M.describe.needs_config(build.itemsTab.items[slotCalled(at).selItemId], { at }, { [at] = state.stats })[at]
	return state
end
function M.remove_item(a)
	need()
	local had = describeAffinities()
	local state = change(function()
		local s = slotCalled(a.slot) or fail("There is no slot " .. tostring(a.slot))
		s:SetSelItemId(0)
		build.itemsTab:PopulateSlots()
	end)
	state.affinity_lost = affinityLost(had, state.affinities)
	return state
end
-- Another set of gear in the same build: a set to open, a copy of the one now open, a new name, or a set to delete
-- Skills granted by gear come and go with it, so each set remembers which skill was the main one
function M.item_set(a)
	return change(function()
		local tab = build.itemsTab
		local function open(id)
			mainOf[tab.activeItemSetId] = label(build.mainSocketGroup)
			tab:SetActiveItemSet(id)
			recalc()
			local want = mainOf[id]
			if want and label(build.mainSocketGroup) ~= want then
				for i in ipairs(build.skillsTab.socketGroupList) do if label(i) == want then build.mainSocketGroup = i; break end end
			end
		end
		local function at(id) for i, other in ipairs(tab.itemSetOrderList) do if other == id then return i end end fail("There is no item set " .. tostring(id)) end
		if a.copy then
			local from = tab.activeItemSet
			local set = tab:NewItemSet(nil, a.name or "Set " .. (#tab.itemSetOrderList + 1))
			for k, v in pairs(from) do if k ~= "id" and k ~= "title" then set[k] = type(v) == "table" and copyTable(v) or v end end
			open(set.id)
		elseif a.remove then
			if #tab.itemSetOrderList < 2 then fail("The last item set cannot be deleted") end
			local i = at(a.remove)
			if a.remove == tab.activeItemSetId then open(tab.itemSetOrderList[i == 1 and 2 or i - 1]) end
			mainOf[a.remove] = nil
			tab:DeleteItemSet(a.remove, i)
		elseif a.name then
			local id = a.id or tab.activeItemSetId
			at(id)
			tab:RenameItemSet(id, a.name)
		elseif a.id then at(a.id); open(a.id)
		else fail("Give id to open a set, or copy, name or remove") end
	end)
end
-- The weapon set held (I, II, or III with a passive that grants it), as with the swap key in game
function M.weapon_set(a)
	return change(function()
		local count = setCount()
		if a.set < 1 or a.set > count then fail("This character has " .. count .. " weapon sets") end
		build.itemsTab.activeItemSet.weaponSet = a.set
	end)
end
local function tooltipLines(item, slot)
	local tab, tip = build.itemsTab, new("Tooltip"):Tooltip()
	local diff, flavour = tab.showStatDifferences, main.showFlavourText
	tab.showStatDifferences, main.showFlavourText = false, true
	local ok, err = pcall(tab.AddItemTooltip, tab, tip, item, slot, false, 600)
	tab.showStatDifferences, main.showFlavourText = diff, flavour
	if not ok then error(err, 0) end
	local lines = array({})
	for _, l in ipairs(tip.lines) do
		if not l.text then if #lines > 0 and lines[#lines] ~= "" then lines[#lines + 1] = "" end
		elseif not l.text:find("Tip: ", 1, true) then lines[#lines + 1] = l.text end
	end
	while lines[#lines] == "" do lines[#lines] = nil end
	return lines
end
-- PoB's own tooltip, colour codes included, and what the build is without the item
function M.item_tip(a)
	need()
	local item, slot
	if a.unique or a.text then item = readItem(a)
	else
		slot = squire.slot(a.slot) or build.itemsTab.slots[a.slot]
		item = slot and build.itemsTab.items[slot.selItemId or 0] or fail("There is no item in " .. tostring(a.slot))
	end
	local res = { lines = tooltipLines(item, slot), rarity = item.rarity, bonded = M.describe.bonded(item) }
	local held = slot and (slot.slotName:find("^Weapon %d Swap") and 2 or slot.slotName:find("^Weapon %d Set 3") and 3 or slot.slotName:find("^Weapon") and 1)
	if held and held ~= build.calcsTab.mainEnv.weaponSet then res.other_set = held
	elseif slot then
		local calc = build.calcsTab:GetMiscCalculator()
		res.now, res.without = pick(build.calcsTab.mainOutput), pick(calc({ repSlotName = slot.slotName }))
	end
	return res
end
-- Sorts rows with dps, ehp and name: what the goal asks for first
local function better(goal)
	local by, second = goal == "ehp" and "ehp" or "dps", goal == "ehp" and "dps" or "ehp"
	return function(x, y)
		if x[by] ~= y[by] then return x[by] > y[by] end
		if x[second] ~= y[second] then return x[second] > y[second] end
		return x.name < y.name
	end
end
-- Every unique that fits a slot, by what it does to this build; rolls are the middle of their range
function M.uniques(a)
	need()
	local slot = slotNamed(a.slot)
	if slot.slotName:find("^Prospero's Coin") then return M.describe.coins(slot, a) end
	local calc, base, rows, q = build.calcsTab:GetMiscCalculator(), pick(build.calcsTab.mainOutput), array({}), (a.query or ""):lower()
	local charm = slot.slotName:find("^Charm") ~= nil
	local worn, giver = {}, charm and charmSource()
	if charm then
		for _, s in ipairs(slots()) do
			local item = s.slotName:find("^Charm") and s ~= slot and build.itemsTab.items[s.selItemId or 0]
			if item then worn[(isUnique(item) and item.title or item.baseName):lower()] = true end
		end
	end
	local function row(key, u, text)
		if not build.itemsTab:IsItemValidForSlot(u, slot.slotName) then return end
		local id = key and u.title or u.baseName
		local grants = giver and charmGrants(id) or nil
		local words = { key or u.baseName, clean(table.concat(itemLines(u), "\n")) }
		for _, g in ipairs(grants or {}) do words[#words + 1] = g.text end
		if not table.concat(words, "\n"):lower():find(q, 1, true) then return end
		local assumes
		if key then
			local filled, how = M.describe.filled(u, slot, a.goal, calc)
			if filled then u, assumes, text = filled, how, filled:BuildRaw() end
		end
		local fine, out = pcall(calc, { repSlotName = slot.slotName, repItem = u })
		if not fine then return end
		local p = pick(out)
		rows[#rows + 1] = { unique = key, text = text, name = clean(u.title or u.name), base = u.baseName, type = u.type, level = u.requirements and u.requirements.level or 0, dps = p.CombinedDPS or 0, ehp = p.TotalEHP or 0, worse = broken(p, base), runs_out = M.describe.runs_out(p, base), grants = grants, already = grants and worn[id:lower()] or nil, assumes = assumes }
	end
	for key, u in pairs(uniqueList()) do if not u.unreleased then row(key, u) end end
	-- A plain charm is worth as much here as a unique one
	if charm then
		for _, list in pairs(build.data.itemBaseLists) do
			for _, b in ipairs(list) do
				if b.base.type == "Charm" then local text = "Rarity: NORMAL\n" .. b.name; row(nil, readItem({ text = text }), text) end
			end
		end
	end
	table.sort(rows, better(a.goal))
	local total = #rows
	for i = total, 61, -1 do rows[i] = nil end
	return { slot = a.slot, dps = base.CombinedDPS or 0, ehp = base.TotalEHP or 0, total = total, results = rows }
end

-- ---------- making and changing an item: a draft is PoB's own item text, the build changes only when it is equipped
local NONE = "None"
local function newItem(a)
	local entry
	for _, list in pairs(build.data.itemBaseLists) do for _, b in ipairs(list) do if b.name:lower() == a.base:lower() then entry = entry or b end end end
	if not entry then fail("There is no base item named " .. a.base) end
	local base, item = entry.base, new("Item"):Item()
	local small = base.flask or base.charm or base.type == "Charm" or base.type == "Prospero's Coin" or base.type == "Transcendent Limb"
	item.name, item.base, item.baseName, item.charmLimit, item.spiritValue = entry.name, base, entry.name, entry.charmLimit, entry.spiritValue
	for _, k in ipairs({ "buffModLines", "enchantModLines", "runeModLines", "classRequirementModLines", "implicitModLines", "explicitModLines", "sockets", "runes" }) do item[k] = {} end
	item.quality = base.quality and 0 or nil
	if base.socketLimit and (base.weapon or base.armour or base.tags.wand or base.tags.staff or base.tags.sceptre) then
		for i = 1, base.socketLimit do item.sockets[i] = { group = 0 } end
		item.itemSocketCount = #item.sockets
	end
	item.jewelSocketCount = base.jewelSocketLimit
	item.rarity = small and a.rarity ~= "NORMAL" and "MAGIC" or a.rarity or "RARE"
	item.crafted = item.rarity ~= "NORMAL" or nil
	if item.rarity == "RARE" then item.title = a.title or "New Item" end
	if base.implicit then
		local i = 1
		for line in base.implicit:gmatch("[^\n]+") do
			local modList, extra = modLib.parseMod(line)
			item.implicitModLines[i] = { line = line, extra = extra, modList = modList or {}, modTags = base.implicitModTypes and base.implicitModTypes[i] or {} }
			i = i + 1
		end
	end
	if base.variantList then item.variantList, item.variant, item.baseLines = copyTable(base.variantList, true), 1, {} end
	if base.type == "Jewel" and base.subType == "Radius" then item.jewelRadiusLabel = "Small" end
	item:NormaliseQuality()
	item:BuildAndParseRaw()
	return item
end
local function draftItem(a)
	if a.base then return newItem(a) end
	if a.text or a.unique then return readItem(a) end
	local s = slotNamed(a.slot)
	local on = build.itemsTab.items[s.selItemId or 0] or fail("The slot " .. a.slot .. " is empty: give base, text or unique")
	return new("Item"):Item(on:BuildRaw())
end
local function copyOf(item) return new("Item"):Item(item:BuildRaw()) end
local function limitOf(item, list) return item.crafted and (item[list].limit or item.affixLimit / 2) or 0 end
local function corruptions(item)
	local out = {}
	for id, mod in pairs(build.data.itemMods.Corruption) do if mod.type == "Corrupted" and item:GetModSpawnWeight(mod) > 0 then out[id] = mod end end
	return out
end
-- Corruption enchants on the item: PoB keeps their text only, so the mod is found again by it
local function corruptedWith(item)
	local out, mods = {}, build.data.itemMods.Corruption
	for _, l in ipairs(item.enchantModLines) do
		if not l.line:find("^Allocates ") then
			local id
			for k, mod in pairs(mods) do if mod.type == "Corrupted" and mod[1] == l.line and item:GetModSpawnWeight(mod) > 0 then id = k end end
			out[#out + 1] = { id = id, line = l.line, mod = l }
		end
	end
	return out
end
local function setCorruptions(item, ids)
	local lines, groups = {}, {}
	if #ids > 2 then fail("An item takes at most 2 corruption enchants") end
	for _, id in ipairs(ids) do
		local mod = corruptions(item)[id] or fail("This item cannot get the corruption " .. id)
		if groups[mod.group] then fail("Two corruptions of the same kind do not go together") end
		groups[mod.group] = true
		for i, line in ipairs(mod) do lines[#lines + 1] = { line = (mod.modTags[1] and "{tags:" .. table.concat(mod.modTags, ",") .. "}" or "") .. line, enchant = true, order = mod.statOrder[i] } end
	end
	table.sort(lines, function(x, y) return x.order < y.order end)
	for _, l in ipairs(item.enchantModLines) do if l.line:find("^Allocates ") then lines[#lines + 1] = l end end
	for _, l in ipairs(lines) do l.order = nil end
	item.enchantModLines = lines
	if #ids > 0 then item.corrupted = true end
	item:BuildAndParseRaw()
end
local function maxSockets(item)
	local base = item.base.socketLimit or 0
	return base > 0 and math.max(base + (item.corrupted and 1 or 0), item.itemSocketCount or 0) or item.itemSocketCount or 0
end
local function setMods(item, ids, rolls)
	local at, groups = { prefixes = 0, suffixes = 0 }, {}
	for _, list in ipairs({ "prefixes", "suffixes" }) do for i = 1, limitOf(item, list) do item[list][i] = { modId = NONE } end end
	for i, id in ipairs(ids) do
		local mod = item.affixes[id] or fail("There is no mod " .. id .. " for this kind of item")
		local list = mod.type == "Prefix" and "prefixes" or "suffixes"
		at[list] = at[list] + 1
		if at[list] > limitOf(item, list) then fail("Too many " .. list .. ": this item takes " .. limitOf(item, list)) end
		if groups[mod.group] then fail("An item cannot have two mods of the same kind: " .. mod[1]) end
		groups[mod.group] = true
		item[list][at[list]] = { modId = id, range = math.max(0, math.min(100, rolls and rolls[i] or 50)) / 100 }
	end
	-- Judged with the other mods on, as some open the way for others
	local tags = {}
	for _, id in ipairs(ids) do for _, t in ipairs(item.affixes[id].tags or {}) do tags[t] = true end end
	for _, id in ipairs(ids) do if item:GetModSpawnWeight(item.affixes[id], tags) <= 0 then fail("This base cannot have " .. item.affixes[id][1]) end end
	item:Craft()
end
local function modText(mod, range)
	local out, ranges = {}, itemLib.getModLineRanges(mod, range or 0.5)
	for i, line in ipairs(mod) do out[i] = clean(itemLib.applyRange(line, ranges[i])) end
	return table.concat(out, " / ")
end
local function percent(range) return math.floor(100 * math.max(0, math.min(1, type(range) == "table" and range[1] or range or 0.5)) + 0.5) end
-- Mods that differ only in strength are one choice with tiers, the strongest first
local function series(item, id)
	local own, out = item.affixes[id], {}
	for k, mod in pairs(item.affixes) do
		if mod.type == own.type and mod.group == own.group and tableDeepEquals(mod.statOrder, own.statOrder) and item:GetModSpawnWeight(mod) > 0 then out[#out + 1] = { id = k, level = mod.level, text = clean(table.concat(mod, " / ")) } end
	end
	table.sort(out, function(x, y) if x.level ~= y.level then return x.level > y.level end return x.id > y.id end)
	return array(out)
end
local function describeDraft(item, slot)
	local res = { text = item:BuildRaw(), name = clean(item.title or item.name), base = item.baseName, type = item.type, rarity = item.rarity, lines = tooltipLines(item, slot), crafted = item.crafted or false,
		quality = item.base.quality and item.quality or nil, level = item.requirements and item.requirements.level or 0, sockets = item.itemSocketCount or 0, max_sockets = maxSockets(item), runes = array({}), corrupted = item.corrupted or false,
		corruptions = array({}), can_corrupt = next(corruptions(item)) ~= nil, prefixes = array({}), suffixes = array({}), rolls = array({}), mods = array({}), bonded = M.describe.bonded(item), choices = M.describe.choices(item), choices_repeat = item.allowDuplicateVariants or nil }
	for i = 1, res.sockets do
		local n, text = item.runes[i] or NONE, nil
		for _, r in ipairs(n ~= NONE and build.itemsTab:GetValidRunesForItem(item) or {}) do if r.name == n then text = clean(table.concat(r.lines, " / ")) end end
		res.runes[i] = { name = n, text = text }
	end
	for i, c in ipairs(corruptedWith(item)) do res.corruptions[i] = { id = c.id, text = clean(itemLib.applyRange(c.line, c.mod.range or 0.5, c.mod.valueScalar)) } end
	if item.crafted then
		for _, list in ipairs({ "prefixes", "suffixes" }) do
			for i = 1, limitOf(item, list) do
				local x = item[list][i]
				local mod = x and item.affixes[x.modId]
				res[list][i] = mod and { id = x.modId, roll = percent(x.range), text = modText(mod, x.range), ranged = table.concat(mod, " "):find("%(%-?[%d%.]+%-%-?[%d%.]+%)") ~= nil, tiers = series(item, x.modId) } or { }
			end
		end
	else
		for i, l in ipairs(item.rangeLineList or {}) do res.rolls[i] = { roll = percent(l.range), text = clean(itemLib.applyRange(l.line, l.range or 0.5, l.valueScalar)), range = clean(l.line) } end
		if item.rarity ~= "UNIQUE" and item.rarity ~= "RELIC" then for i, l in ipairs(item.explicitModLines) do res.mods[i] = clean(itemLib.applyRange(l.line, l.range or 0.5, l.valueScalar)) end end
	end
	if slot then
		local base, calc = pick(build.calcsTab.mainOutput), build.calcsTab:GetMiscCalculator()
		res.slot, res.before, res.after = slot.slotName, base, pick(calc({ repSlotName = slot.slotName, repItem = item }))
		res.worse = broken(res.after, base)
	end
	return res
end

function M.edit_item(a)
	need()
	local item, unknown = draftItem(a)
	local slot = a.slot and slotNamed(a.slot) or nil
	if slot and not build.itemsTab:IsItemValidForSlot(item, slot.slotName) then fail("This item does not fit " .. slot.slotName) end
	if a.choices then M.describe.choose(item, a.choices) end
	if a.quality then
		if not item.base.quality then fail("This item has no quality") end
		item.quality = math.max(0, math.min(100, a.quality)); item:BuildAndParseRaw()
	end
	if a.corrupted ~= nil then
		if a.corrupted == false then
			if #corruptedWith(item) > 0 then setCorruptions(item, {}) end
			item.itemSocketCount = math.min(item.itemSocketCount or 0, math.max(item.base.socketLimit or 0, 0))
		end
		item.corrupted = a.corrupted or nil
		item:UpdateRunes(); item:BuildAndParseRaw()
	end
	if a.corruptions then setCorruptions(item, a.corruptions) end
	if a.sockets then
		if a.sockets < 0 or a.sockets > maxSockets(item) then fail("This item takes at most " .. maxSockets(item) .. " sockets" .. (item.corrupted and "" or ", one more when corrupted")) end
		item.itemSocketCount = a.sockets
		for i = #item.runes, a.sockets + 1, -1 do item.runes[i] = nil end
		item:UpdateRunes(); item:BuildAndParseRaw()
	end
	if a.runes then
		if #a.runes > (item.itemSocketCount or 0) then fail("This item has " .. (item.itemSocketCount or 0) .. " sockets") end
		local known = {}
		for _, r in ipairs(build.itemsTab:GetValidRunesForItem(item)) do known[r.name:lower()] = r end
		local used = {}
		for i = 1, item.itemSocketCount or 0 do
			local n = a.runes[i] or NONE
			local r = known[n:lower()] or fail(n .. " does not go into this item")
			used[r.name] = (used[r.name] or 0) + 1
			if r.limit and used[r.name] > r.limit then fail(r.name .. " is limited to " .. r.limit) end
			item.runes[i] = r.name
		end
		item:UpdateRunes(); item:BuildAndParseRaw()
	end
	if a.mods then
		if not item.crafted then fail("Only an item made here from a base has mods to choose. Use keep_lines and add_mods on this one") end
		setMods(item, a.mods, a.rolls)
	elseif a.rolls then
		if item.crafted then fail("Give mods together with rolls") end
		for i, l in ipairs(item.rangeLineList or {}) do if a.rolls[i] then l.range = math.max(0, math.min(100, a.rolls[i])) / 100 end end
		item:BuildAndParseRaw()
	end
	if a.keep_lines or a.add_mods then
		if item.crafted or item.rarity == "UNIQUE" or item.rarity == "RELIC" then fail("Only the mods of a copied magic or rare item can be changed line by line") end
		if a.keep_lines then
			local kept = {}
			for _, i in ipairs(a.keep_lines) do kept[#kept + 1] = item.explicitModLines[i] or fail("There is no mod line " .. i) end
			item.explicitModLines = kept
		end
		for _, id in ipairs(a.add_mods or {}) do
			local mod = item.affixes and item.affixes[id] or fail("There is no mod " .. id .. " for this kind of item")
			for _, line in ipairs(mod) do item.explicitModLines[#item.explicitModLines + 1] = { line = itemLib.applyRange(line, 0.5), modTags = mod.modTags or {} } end
		end
		item:BuildAndParseRaw()
	end
	local res, had = describeDraft(item, slot), describeAffinities()
	local with = slot and { slot = slot.slotName, item = item } or nil
	-- Those of the item itself, counted with it on
	res.affinities = array({})
	local own = affinitiesOf(item)
	if #own > 0 then
		local dbs = affinityCounts(with)
		for i, x in ipairs(own) do res.affinities[i] = describeAffinity(x, dbs, slot and slot.slotName, res.name, slot and (slot.weaponSet or slot.parentSlot and slot.parentSlot.weaponSet)) end
	end
	res.untagged_lines = array(unknown or {})
	res.affinity_lost = with and affinityLost(had, describeAffinities(with)) or array({})
	return res
end

-- Of each kind of mod that can come on this item, the best tier this character's level can wear. fine: which to look at
local function bestTiers(item, tags, fine)
	local found = {}
	for id, mod in pairs(item.affixes) do
		if fine(mod) and item:GetModSpawnWeight(mod, tags) > 0 then
			local key = mod.type .. ":" .. tostring(mod.group) .. ":" .. table.concat(mod.statOrder or {}, ",")
			local wear, old = math.floor(mod.level * 0.8) <= build.characterLevel, found[key]
			if not old or (wear and not old.wear) or (wear == old.wear and (wear and mod.level > old.mod.level or not wear and mod.level < old.mod.level)) or (wear == old.wear and mod.level == old.mod.level and id > old.id) then found[key] = { id = id, mod = mod, wear = wear } end
		end
	end
	return found
end
-- What could go in one place of a draft (a prefix, suffix, socket or corruption), by what it does to the build
function M.item_options(a)
	need()
	local slot, kind, item = slotNamed(a.slot), a.kind, draftItem(a)
	local at, calc = a.index or 1, build.calcsTab:GetMiscCalculator()
	local function measure(it) return pick(calc({ repSlotName = slot.slotName, repItem = it })) end
	local now, rows = measure(item), array({})
	local function row(name, text, it, more)
		local ok, p = pcall(measure, it)
		if not ok then return end
		local r = more or {}
		local base = pick(build.calcsTab.mainOutput)
		r.name, r.text, r.dps, r.ehp, r.worse, r.runs_out = name, text, p.CombinedDPS or 0, p.TotalEHP or 0, broken(p, base), M.describe.runs_out(p, base)
		rows[#rows + 1] = r
	end
	if kind == "rune" then
		if at > (item.itemSocketCount or 0) then fail("This item has no socket " .. at) end
		for _, r in ipairs(build.itemsTab:GetValidRunesForItem(item)) do
			local used = 0
			for i = 1, item.itemSocketCount do if i ~= at and item.runes[i] == r.name then used = used + 1 end end
			if r.name ~= NONE and not (r.limit and used >= r.limit) then
				local it = copyOf(item)
				for i = 1, it.itemSocketCount do it.runes[i] = it.runes[i] or NONE end
				it.runes[at] = r.name
				it:UpdateRunes(); it:BuildAndParseRaw()
				row(r.name, clean(table.concat(r.lines, " / ")), it, { id = r.name, level = r.req, limit = r.limit })
			end
		end
	elseif kind == "corruption" then
		local have = {}
		for i, c in ipairs(corruptedWith(item)) do if i ~= at and c.id then have[#have + 1] = c.id end end
		local taken = {}
		for _, id in ipairs(have) do taken[build.data.itemMods.Corruption[id].group] = true end
		for id, mod in pairs(corruptions(item)) do
			if not taken[mod.group] then
				local it, ids = copyOf(item), { id }
				for _, h in ipairs(have) do ids[#ids + 1] = h end
				setCorruptions(it, ids)
				row(modText(mod), nil, it, { id = id, level = mod.level })
			end
		end
	elseif kind == "prefix" or kind == "suffix" or kind == "mod" then
		if kind == "mod" and item.crafted or kind ~= "mod" and not item.crafted then fail(item.crafted and "Choose prefix or suffix" or "Choose mod: this item was not made here") end
		if not item.affixes then fail("PoB has no mods for this kind of item") end
		local list, groups, tags = kind == "prefix" and "prefixes" or "suffixes", {}, {}
		if kind ~= "mod" then
			if at < 1 or at > limitOf(item, list) then fail("This item takes " .. limitOf(item, list) .. " " .. list) end
			for _, l in ipairs({ "prefixes", "suffixes" }) do
				for i = 1, limitOf(item, l) do
					local mod = (l ~= list or i ~= at) and item.affixes[item[l][i] and item[l][i].modId]
					if mod then groups[mod.group] = true; for _, t in ipairs(mod.tags or {}) do tags[t] = true end end
				end
			end
		end
		-- One row for each kind of mod, tried with the best tier this character's level can wear, at a middle roll
		local there = {}
		local function shape(line) return (clean(line):gsub("%(%-?[%d%.]+%-%-?[%d%.]+%)", "#"):gsub("%d[%d%.]*", "#")) end
		if kind == "mod" then for _, l in ipairs(item.explicitModLines) do there[shape(l.line)] = true end end
		local found = bestTiers(item, tags, function(mod)
			return (kind == "mod" and (mod.type == "Prefix" or mod.type == "Suffix") or mod.type:lower() == kind) and not groups[mod.group] and not (#mod == 1 and there[shape(mod[1])])
		end)
		for _, f in pairs(found) do
			local it = copyOf(item)
			if kind == "mod" then
				for _, line in ipairs(f.mod) do it.explicitModLines[#it.explicitModLines + 1] = { line = itemLib.applyRange(line, 0.5), modTags = f.mod.modTags or {} } end
				it:BuildAndParseRaw()
			else
				it[list][at] = { modId = f.id, range = 0.5 }
				it:Craft()
			end
			row(modText(f.mod), nil, it, { id = f.id, level = math.floor(f.mod.level * 0.8), affix = f.mod.type })
		end
	else fail("kind is prefix, suffix, mod, rune or corruption") end
	table.sort(rows, better(a.goal))
	return { slot = a.slot, kind = kind, index = at, dps = now.CombinedDPS or 0, ehp = now.TotalEHP or 0, total = #rows, results = rows }
end

function M.item_bases(a)
	need()
	local slot, out, seen = slotNamed(a.slot), array({}), {}
	for kind, list in pairs(build.data.itemBaseLists) do
		for _, b in ipairs(list) do
			local try = { base = b.base, type = b.base.type, baseName = b.name, name = b.name, rarity = "RARE" }
			local ok, fine = pcall(build.itemsTab.IsItemValidForSlot, build.itemsTab, try, slot.slotName)
			if ok and fine and not seen[b.name] then seen[b.name] = true; out[#out + 1] = { name = b.name, kind = kind, type = b.base.type, level = b.base.req and b.base.req.level or 0 } end
		end
	end
	table.sort(out, function(x, y) if x.kind ~= y.kind then return x.kind < y.kind end if x.level ~= y.level then return x.level > y.level end return x.name < y.name end)
	return out
end
function M.level(a)
	-- The enemy's level comes with it, as in PoB's window
	return change(function() build.characterLevel = math.max(1, math.min(100, math.floor(tonumber(a.level) or 1))); build.characterLevelAutoMode = false; build.configTab:BuildModList() end)
end

-- ---------- config: what the numbers assume about the character and the enemy
local OPTIONS
local function options()
	if not OPTIONS then
		OPTIONS = {}
		for _, v in ipairs(LoadModule("Modules/ConfigOptions")) do
			if v.var and v.label and v.type ~= "text" then OPTIONS[#OPTIONS + 1] = v; OPTIONS[v.var] = v end
		end
	end
	return OPTIONS
end
local function option(v, long)
	local tab = build.configTab
	local value = tab.input[v.var]
	if value == nil and v.type ~= "check" then value = tab.placeholder[v.var] end
	if value == nil and v.type == "check" then value = false end
	local out = { id = v.var, label = clean(v.label):gsub(":$", ""), value = value }
	if long then
		out.type = v.type == "check" and "yes/no" or v.type == "list" and "choice" or "number"
		if v.list then out.choices = array({}); for _, x in ipairs(v.list) do table.insert(out.choices, { value = x.val, label = clean(x.label) }) end end
	end
	return out
end
local function matters(v)
	local control = build.configTab.varControls[v.var]
	local ok, shown = pcall(function() return control and control:IsShown() end)
	return ok and shown
end
-- The options that are set and count for this build
local function describeConfig()
	local out, tab = array({}), build.configTab
	for _, v in ipairs(options()) do
		local value = tab.input[v.var]
		if v.var == "enemyIsBoss" or value and value ~= v.defaultState and value ~= (v.list and v.defaultIndex and v.list[v.defaultIndex] and v.list[v.defaultIndex].val) and value ~= "AVERAGE" and matters(v) then out[#out + 1] = option(v) end
	end
	return out
end
function M.config(a)
	need()
	if a.set then
		return change(function()
			local tab = build.configTab
			for id, value in pairs(a.set) do
				local v = options()[id] or fail("There is no config option " .. tostring(id) .. ". Look for it with query.")
				if v.type == "check" then
					if type(value) ~= "boolean" then fail(id .. " is true or false") end
				elseif v.type == "list" then
					local known, names = false, {}
					for _, x in ipairs(v.list) do known = known or x.val == value; names[#names + 1] = tostring(x.val) end
					if not known then fail(id .. " is one of " .. table.concat(names, ", ")) end
				elseif type(value) ~= "number" or value ~= value or math.abs(value) > 1e9 then fail(id .. " is a number") end
				tab.input[id] = value
			end
			tab:UpdateControls()
			tab:BuildModList()
		end)
	end
	local out, q = array({}), a.query and a.query:lower()
	for _, v in ipairs(options()) do
		local used = matters(v)
		if q and (clean(v.label) .. " " .. v.var):lower():find(q, 1, true) or not q and used then
			local o = option(v, true)
			o.used = used and true or false
			out[#out + 1] = o
		end
	end
	for i, o in ipairs(out) do o.at = i end
	table.sort(out, function(x, y) if x.used ~= y.used then return x.used end return x.at < y.at end)
	for i, o in ipairs(out) do o.at = nil; if i > 80 then out[i] = nil end end
	return { config = describeConfig(), options = out, note = "used: PoB finds something in this build that asks for the option; the others change nothing now" }
end

-- ---------- every skill and every weapon set at once
function M.summary()
	need()
	local tab, main, held = build.itemsTab.activeItemSet, build.mainSocketGroup, build.itemsTab.activeItemSet.weaponSet
	local ok, res = pcall(function()
		local skills, sets, bySet = array({}), array({}), {}
		local count = setCount()
		for i, g in ipairs(build.skillsTab.socketGroupList) do
			if g.enabled ~= false and #(g.displaySkillList or {}) > 0 then
				for set = 1, count do
					if g["set" .. set] ~= false then
						build.mainSocketGroup, tab.weaponSet = i, set
						local _, o = build.calcsTab.calcs.getMiscCalculator(build)
						local row = { group = i, skill = label(i), weapon_set = set, stats = pick(o) }
						if (row.stats.CombinedDPS or 0) > 0 and (not bySet[set] or row.stats.CombinedDPS > bySet[set].stats.CombinedDPS) then bySet[set] = row end
						bySet[-set] = bySet[-set] or row
						if (row.stats.CombinedDPS or 0) > 0 or g.source ~= "Default Attack" and g.source ~= "Thorns" then skills[#skills + 1] = row end
					end
				end
			end
		end
		for set = 1, count do
			local row, weapons = bySet[set] or bySet[-set], array({})
			for _, w in ipairs(describeWeapons()) do if w.weapon_set == set then table.insert(weapons, w.name) end end
			if row then sets[#sets + 1] = { set = set, weapons = weapons, with_skill = row.skill, stats = row.stats } end
		end
		return { skills = skills, weapon_sets = sets, main_skill = main, points = points(), config = describeConfig(), note = "The numbers of a weapon set are those while with_skill is used: some skills change defences too" }
	end)
	build.mainSocketGroup, tab.weaponSet = main, held
	if not ok then error(res, 0) end
	return res
end

-- ---------- this build against another code
local function picture()
	local t = { passives = {}, gems = {}, items = {}, names = {}, stats = pick(build.calcsTab.mainOutput), tree = build.spec.treeVersion, skill = label(build.mainSocketGroup),
		character = { class = build.spec.curClassName, ascendancy = build.spec.curAscendClassName, level = build.characterLevel }, points = points(), config = {} }
	for id, n in pairs(build.spec.allocNodes) do
		if n.type ~= "ClassStart" and n.type ~= "AscendClassStart" then t.passives[id] = { set = n.allocMode or 0, name = n.dn, type = n.type, ascendancy = n.ascendancyName, attribute = n.isAttribute and n.dn or nil } end
	end
	for _, g in ipairs(build.skillsTab.socketGroupList) do
		if g.source ~= "Default Attack" and g.source ~= "Thorns" then
			local name, list, on, all = nil, {}, g.enabled ~= false, {}
			for _, gem in ipairs(g.gemList) do
				local n = gemName(gem)
				if (effect(gem) or {}).support then list[#list + 1] = n elseif not name then name, on = n, on and gem.enabled ~= false end
				all[n] = all[n] or { on = gem.enabled ~= false, level = gem.level, quality = gem.quality, support = (effect(gem) or {}).support }
			end
			if name then
				local key, i = name, 1
				while t.gems[key] do i = i + 1; key = name .. " #" .. i end
				t.gems[key] = { supports = list, on = on, all = all }
			end
		end
	end
	for _, s in ipairs(build.itemsTab.orderedSlots) do
		local item = build.itemsTab.items[s.selItemId or 0]
		if item and (not s.nodeId or build.spec.allocNodes[s.nodeId]) then t.items[s.slotName] = { name = clean(item.title or item.name), text = table.concat(itemLines(item), "\n") .. (item.baseName or "") } end
	end
	for _, o in ipairs(describeConfig()) do t.config[o.id] = o end
	return t
end
local function keys(...)
	local seen, out = {}, {}
	for _, t in ipairs({ ... }) do for k in pairs(t) do if not seen[k] then seen[k] = true; out[#out + 1] = k end end end
	table.sort(out)
	return out
end
function M.compare(a)
	need()
	local xml = readCode(a)
	local now, mine = snapshot(), picture()
	local mySum, theirSum = M.summary(), nil
	local ok, other = pcall(function() open({ xml = xml, name = "other" }); theirSum = M.summary(); return picture() end)
	open(now)
	if not ok then error(other, 0) end
	local r = { name = a.name, now = mine.character, other = other.character, refund = array({}), take = array({}), attributes = array({}), gems = array({}), items = array({}), stats = array({}), config = array({}), points = { now = mine.points, other = other.points } }
	if mine.tree ~= other.tree then r.note = "The two are on different passive trees (" .. mine.tree .. " and " .. other.tree .. "): convert the older one first for an exact list of passives" end
	for _, id in ipairs(keys(mine.passives, other.passives)) do
		local m, o = mine.passives[id], other.passives[id]
		local function row(n) return { id = id, name = n.name, type = n.type, weapon_set = n.set, ascendancy = n.ascendancy } end
		if m and (not o or o.set ~= m.set) then table.insert(r.refund, row(m)) end
		if o and (not m or o.set ~= m.set) then table.insert(r.take, row(o)) end
		if m and o and m.attribute ~= o.attribute then table.insert(r.attributes, { id = id, now = m.attribute, other = o.attribute }) end
	end
	for _, name in ipairs(keys(mine.gems, other.gems)) do
		local m, o = mine.gems[name], other.gems[name]
		local function without(x, y) local had, out = {}, array({}); for _, g in ipairs(y or {}) do had[g] = true end; for _, g in ipairs(x or {}) do if not had[g] then table.insert(out, g) end end return out end
		local add, remove = without(o and o.supports, m and m.supports), without(m and m.supports, o and o.supports)
		local row = { skill = name, only = not m and "other" or not o and "now" or nil, add = add, remove = remove }
		local differs = row.only or #add + #remove > 0
		if m and o then
			if m.on ~= o.on then row.enabled = { now = m.on, other = o.on }; differs = true end
			local switched, changed = array({}), array({})
			for _, gem in ipairs(keys(m.all, o.all)) do
				local x, y = m.all[gem], o.all[gem]
				if x and y then
					if x.support and x.on ~= y.on then table.insert(switched, { name = gem, now = x.on, other = y.on }) end
					local d = { name = gem }
					for _, k in ipairs({ "level", "quality" }) do if (x[k] or 0) ~= (y[k] or 0) then d[k] = { now = x[k] or 0, other = y[k] or 0 } end end
					if d.level or d.quality then table.insert(changed, d) end
				end
			end
			if #switched > 0 then row.switched = switched; differs = true end
			if #changed > 0 then row.changed = changed; differs = true end
		end
		if differs then table.insert(r.gems, row) end
	end
	for _, slot in ipairs(keys(mine.items, other.items)) do
		local m, o = mine.items[slot], other.items[slot]
		if not m or not o or m.text ~= o.text or m.name ~= o.name then table.insert(r.items, { slot = slot, now = m and m.name, other = o and o.name }) end
	end
	for _, k in ipairs(keys(mine.stats, other.stats)) do
		local m, o = mine.stats[k] or 0, other.stats[k] or 0
		if math.abs(m - o) > 0.005 then table.insert(r.stats, { stat = k, now = m, other = o }) end
	end
	for _, k in ipairs(keys(mine.config, other.config)) do
		local m, o = mine.config[k], other.config[k]
		if (m and m.value) ~= (o and o.value) then table.insert(r.config, { id = k, label = (m or o).label, now = m and m.value, other = o and o.value }) end
	end
	r.main_skill = { now = mine.skill, other = other.skill }
	-- Every skill with every weapon set, side by side: DPS, EHP and what differs
	local function both(x, y)
		local out = {}
		x, y = x and x.stats or {}, y and y.stats or {}
		for _, k in ipairs(keys(x, y)) do if k == "CombinedDPS" or k == "TotalEHP" or math.abs((x[k] or 0) - (y[k] or 0)) > 0.005 then out[k] = { now = x[k], other = y[k] } end end
		return out
	end
	-- Two groups with one skill are told apart by their order
	local function byName(rows)
		local seen, count, out, order = {}, {}, {}, {}
		for _, row in ipairs(rows) do
			if not seen[row.group] then count[row.skill] = (count[row.skill] or 0) + 1; seen[row.group] = count[row.skill] end
			local key = row.skill .. (seen[row.group] > 1 and " #" .. seen[row.group] or "")
			out[key .. "|" .. row.weapon_set] = { name = key, set = row.weapon_set, stats = row.stats }
			order[#order + 1] = key .. "|" .. row.weapon_set
		end
		return out, order
	end
	local x, order = byName(mySum.skills)
	local y, more = byName(theirSum.skills)
	for _, k in ipairs(more) do if not x[k] then order[#order + 1] = k end end
	r.skills, r.weapon_sets = array({}), array({})
	for _, k in ipairs(order) do
		local m, o = x[k], y[k]
		table.insert(r.skills, { skill = (m or o).name, weapon_set = (m or o).set, only = not m and "other" or not o and "now" or nil, stats = both(m, o) })
	end
	for set = 1, 3 do
		local m, o
		for _, w in ipairs(mySum.weapon_sets) do if w.set == set then m = w end end
		for _, w in ipairs(theirSum.weapon_sets) do if w.set == set then o = w end end
		if m or o then table.insert(r.weapon_sets, { set = set, weapons = { now = m and m.weapons, other = o and o.weapons }, with_skill = { now = m and m.with_skill, other = o and o.with_skill }, stats = both(m, o) }) end
	end
	r.same = #r.refund + #r.take + #r.attributes + #r.gems + #r.items + #r.stats + #r.config == 0
	return r
end

-- ---------- several builds side by side
-- "same": every option of the open build's config; "enemy": only what is said of the enemy; "own": each keeps its own.
-- Custom mods and quest rewards belong to a build, not to the assumptions
local function shared(id, kind)
	if kind == "own" or id == "customMods" or id:find("^quest") then return false end
	return kind == "same" or id:lower():find("enemy", 1, true) ~= nil or id == "resistancePenalty"
end
local function valuesOf() local t = {}; for _, o in ipairs(describeConfig()) do t[o.id] = o end return t end
-- PoB makes a Ranger of a build whose passive tree is missing or names no class. Gives what <Build> says of the character
local function identity(xml)
	local root, says, specs, active = (common.xml.ParseXML(xml) or {})[1], {}, {}, 1
	if not root then return says end -- not XML: PoB will say so
	for _, node in ipairs(root) do
		if node.elem == "Build" then says = node.attrib
		elseif node.elem == "Spec" then specs, active = { node }, 1
		elseif node.elem == "Tree" then
			specs, active = {}, tonumber(node.attrib.activeSpec) or 1
			for _, e in ipairs(node) do if e.elem == "Spec" then specs[#specs + 1] = e end end
		end
	end
	local spec = specs[active]
	if not spec then fail(#specs == 0 and "This build has no passive tree, so its class is not known" or "This build uses passive tree " .. active .. " and has " .. #specs) end
	if spec.attrib.treeVersion and not treeVersions[spec.attrib.treeVersion] then fail("PoB does not know the passive tree of this build, " .. spec.attrib.treeVersion) end
	local link = false
	for _, e in ipairs(spec) do link = link or e.elem == "URL" end
	if not link and not spec.attrib.nodes or spec.attrib.nodes and not spec.attrib.classId and not spec.attrib.classInternalId then fail("The passive tree of this build does not name its class") end
	return says
end
function M.line_up(a)
	need()
	local kind, now, mine = a.config or "same", snapshot(), { input = {}, level = build.configTab.enemyLevel }
	for id, v in pairs(build.configTab.input) do mine.input[id] = v end
	local function row(b, changed)
		local sum, best = M.summary(), nil
		for _, k in ipairs(sum.skills) do if (k.stats.CombinedDPS or 0) > 0 and (not best or k.stats.CombinedDPS > best.dps) then best = { skill = k.skill, weapon_set = k.weapon_set, dps = k.stats.CombinedDPS } end end
		return { name = b.name or "build", class = build.spec.curClassName, ascendancy = build.spec.curAscendClassName, level = build.characterLevel, tree = build.spec.treeVersion, main_skill = label(build.mainSocketGroup),
			stats = pick(build.calcsTab.mainOutput), best = best, points = points(), quest_rewards = M.describe.quest_rewards(), enemy_level = build.configTab.enemyLevel, config_changed = changed }
	end
	local out = array({ row({ name = name }, array({})) })
	out[1].open = true
	for _, b in ipairs(a.builds) do
		local step = "unreadable"
		local ok, r = pcall(function()
			if b.error then fail(b.error) end
			local xml = readCode(b)
			step = "identity_missing"
			local says = identity(xml)
			step = "not_loaded"
			open({ xml = xml, name = b.name or "build" })
			step = "identity_mismatch"
			for k, v in pairs({ className = build.spec.curClassName, ascendClassName = build.spec.curAscendClassName }) do
				if says[k] and says[k] ~= v then fail("This build says " .. says[k] .. " and its passive tree is " .. v) end
			end
			step = "failed"
			local changed = array({})
			if kind ~= "own" then
				local tab, was = build.configTab, valuesOf()
				for id in pairs(tab.input) do if shared(id, kind) then tab.input[id] = nil end end
				for id, v in pairs(mine.input) do if shared(id, kind) then tab.input[id] = v end end
				-- Left open, PoB takes it from the level of each character
				tab.input.enemyLevel = mine.level
				tab:UpdateControls(); tab:BuildModList(); recalc()
				local used = valuesOf()
				for _, id in ipairs(keys(was, used)) do
					local x, y = was[id], used[id]
					if id ~= "enemyLevel" and (x and x.value) ~= (y and y.value) then changed[#changed + 1] = { id = id, label = (x or y).label, own = x and x.value, used = y and y.value } end
				end
			end
			return row(b, changed)
		end)
		out[#out + 1] = ok and r or { name = b.name or "build", error = (tostring(r):gsub("^[^\n]-:%d+: ", "")), error_code = step }
	end
	open(now)
	return { config = kind, builds = out, note = "DPS is that of each build's main skill; best is its strongest skill with any weapon set. With config same, an option the open build ticks (Rage, charges, Onslaught) counts for the others too, whether or not they can bring it about" }
end

-- Flasks and charms of another build into this one's empty slots
function M.copy_flasks(a)
	need()
	local xml, now, found = readCode(a), snapshot(), {}
	local ok, err = pcall(function()
		open({ xml = xml, name = "other" })
		wearCharms(xml)
		for _, s in ipairs(build.itemsTab.orderedSlots) do
			local item = build.itemsTab.items[s.selItemId or 0]
			if item and (s.slotName:find("^Flask") or s.slotName:find("^Charm")) then found[#found + 1] = { slot = s.slotName, text = item:BuildRaw() } end
		end
	end)
	open(now)
	if not ok then error(err, 0) end
	if #found == 0 then fail("That build has no flasks or charms") end
	local copied = array({})
	local state = change(function()
		for _, f in ipairs(found) do
			for _, s in ipairs(slots()) do
				if s.slotName == f.slot and (s.selItemId or 0) == 0 then
					local item = readItem({ text = f.text })
					build.itemsTab:AddItem(item, true)
					s:SetSelItemId(item.id)
					copied[#copied + 1] = f.slot
				end
			end
		end
		if #copied == 0 then fail("This build's flask and charm slots are full already") end
		build.itemsTab:PopulateSlots()
	end)
	state.copied = copied
	return state
end
-- ---------- what a number rests on: the conditions of a passive, and config options that the build itself asks for
-- M.describe.conditions(passive): each condition PoB puts on its mods. on = PoB counts it now. sure = it holds by the gear
-- worn, or something in the build can bring it about (way); a condition that holds only because the config says so is not.
local conditionsOf, configHints, needsConfig
do
	local env, said, known
	-- What the gems, gear and passives of the build do, sentence by sentence, without the "if", "when" and "while" parts
	local function sentences(line, from, out)
		for s in (clean(line):gsub("%s+", " "):lower() .. ". "):gmatch("(.-)%.%s") do
			if s:find("^if ") or s:find("^when") or s:find("^while ") then s = s:match(",%s*(.+)$") or "" end
			s = s:gsub(" if .*$", ""):gsub(" when.*$", ""):gsub(" while .*$", "")
			if s ~= "" and not s:find("cannot") and not s:find("immun") and not s:find(" on you") then out[#out + 1] = { from = from, text = s } end
		end
		return out
	end
	local function doings()
		if said and env == build.calcsTab.mainEnv then return said end
		env, said, known = build.calcsTab.mainEnv, {}, {}
		for _, g in ipairs(build.skillsTab.socketGroupList) do
			for _, gem in ipairs(g.enabled ~= false and (g.source ~= "Default Attack" or #g.gemList > 1) and g.gemList or {}) do
				local ge = gem.enabled ~= false and effect(gem)
				if ge then
					if not ge.support and type(ge.description) == "string" then sentences(ge.description, gemName(gem), said) end
					for _, l in ipairs(gemLines(gem)) do sentences(l, gemName(gem), said) end
				end
			end
		end
		local wildwood = charmSource()
		for _, s in ipairs(slots()) do
			local item = build.itemsTab.items[s.selItemId or 0]
			if item then
				local from = clean(item.title or item.name)
				for _, l in ipairs(itemLines(item)) do sentences(l, from, said) end
				if wildwood and s.slotName:find("^Charm") then
					for _, l in ipairs(charmGrants(isUnique(item) and item.title or item.baseName)) do sentences(l.text, from, said) end
				end
			end
		end
		for _, n in pairs(build.spec.allocNodes) do for _, l in ipairs(n.sd or {}) do sentences(l, n.dn, said) end end
		return said
	end
	-- Who does one of these things: every name, each once
	local function who(fits)
		local out, had = array({}), {}
		for _, d in ipairs(doings()) do if not had[d.from] and fits(d.text) then had[d.from] = true; out[#out + 1] = d.from end end
		return out
	end
	local function doing(patterns) return who(function(t) for _, p in ipairs(patterns) do if t:find(p) then return true end end end)[1] end
	-- "gain a Frenzy Charge", "grants you Onslaught", not "gain Damage for each ..."
	local function gives(t, what)
		for _, verb in ipairs({ "gains?", "grants?", "have" }) do
			for start in t:gmatch("%f[%a]" .. verb .. " ()") do
				local at = t:find(what, start, true)
				if at and at - start <= 14 and not t:sub(start, at - 1):find("%%") then return true end
			end
		end
	end
	local function spends(t, charge)
		for _, verb in ipairs({ "consumes?", "expending" }) do
			local between = t:match(verb .. " ([%a, ]-)" .. charge .. " charge")
			if between and not between:find("grant") and not between:find("gain") then return true end
		end
	end
	local function breaks(t)
		local how = t:match("%f[%a]breaks? ([^%.]-)armour")
		return how and not how:find("increased") and not how:find("more") and not how:find("reduced")
	end
	-- What brings a state of the enemy about: words, or hits of an element by the main skill
	local MAKES = {
		Ignited = { "ignites?%f[%A]", hit = "Fire" }, Chilled = { "chills?%f[%A]", hit = "Cold" }, Frozen = { "freezes?%f[%A]", hit = "Cold" }, Shocked = { "shocks?%f[%A]", hit = "Lightning" }, Electrocuted = { "electrocutes?%f[%A]" },
		Bleeding = { "inflicts? bleeding", "causes? bleeding", "bleeding on hit" }, Poisoned = { "to poison%f[%A]", "poisons? on hit", "inflicts? poison" }, Blinded = { "blinds?%f[%A]" }, Maimed = { "maims?%f[%A]" }, Pinned = { "pins?%f[%A]" },
		Dazed = { "dazes?%f[%A]" }, Hindered = { "hinders?%f[%A]" }, Cursed = { "curses? " }, Marked = { "marks? " }, HasExposure = { "inflicts? [%a ]-exposure", "applies [%a ]-exposure" },
	}
	local SELF = {
		UsedWarcryRecently = { "perform a warcry" }, WarcryUsedRecently = { "perform a warcry" }, UsedWarcryInPast8Seconds = { "perform a warcry" }, Leeching = { "leech" }, LeechingLife = { "leech" },
		RageEffect = { "gains? [^,]-rage%f[%A]", "grants? [^,]-rage%f[%A]" }, Rage = { "gains? [^,]-rage%f[%A]", "grants? [^,]-rage%f[%A]" }, HaveTotem = { "summons? [%a ]-totem" }, SummonedTotemRecently = { "summons? [%a ]-totem" },
	}
	local BUFFS = { Onslaught = "onslaught", AffectedByArcaneSurge = "arcane surge", Adrenaline = "adrenaline", UnholyMight = "unholy might", Phasing = "phasing" }
	local function wayTo(var, enemy)
		local out, skill = build.calcsTab.mainOutput or {}, label(build.mainSocketGroup)
		local charge = var:match("^Removable(%a+)Charge$")
		if charge then
			charge = charge:lower()
			local spender = who(function(t) return spends(t, charge) end)[1]
			local source = spender and who(function(t) return gives(t, charge .. " charge") end)[1]
			return source and spender .. " (charges from " .. source .. ")" or nil
		end
		if enemy then
			if var == "ArmourFullyBroken" then return who(breaks)[1] end
			local m = MAKES[var]
			if not m then return end
			local by = doing(m)
			if by then return by end
			for _, o in ipairs({ out, out.MainHand, out.OffHand }) do if m.hit and type(o) == "table" and (o[m.hit .. "HitAverage"] or 0) > 0 then return skill .. " (" .. m.hit .. " hits)" end end
			return
		end
		if var == "CritRecently" or var == "CritInPast8Sec" then
			local chance, rate = pick(out).CritChance or out.CritChance or 0, tonumber(out.HitSpeed) or tonumber(out.Speed) or 0
			if 1 - (1 - math.min(chance, 100) / 100) ^ (rate * (var == "CritRecently" and 4 or 8)) >= 0.8 then return skill .. " (" .. num(chance) .. "% Critical Hit chance)" end
			return
		end
		if BUFFS[var] then return who(function(t) return gives(t, BUFFS[var]) end)[1] end
		return SELF[var] and doing(SELF[var])
	end
	local standing
	-- Whether something true now is so by the build, and not only by the config
	local function holds(var, db, enemy, kind, deep)
		if var:find("RareOrUnique") then return (build.configTab.input.enemyIsBoss or "Pinnacle") ~= "None" end
		local rows, engine = db:Tabulate(kind == "Condition" and "FLAG" or "BASE", nil, kind .. ":" .. var), db[kind == "Condition" and "conditions" or "multipliers"][var]
		for _, row in ipairs(rows) do
			local source, ok = row.mod.source, true
			if source ~= "Config" then
				for _, tag in ipairs(row.mod) do
					if (tag.type == "Condition" or tag.type == "ActorCondition") and tag.var ~= "Combat" and tag.var ~= "Effective" then
						local c = deep < 3 and standing(tag, db, enemy ~= (tag.actor ~= nil), deep + 1)
						ok = ok and c and c.sure or false
					end
				end
				if ok then return true end
			end
		end
		return #rows == 0 and engine and true or false
	end
	-- Not about how the character plays, or not a condition at all
	local SKIP = { CriticalStrike = true, Combat = true, Effective = true, Level = true, AccuracyDoubled = true, ActiveTotemLimitDoubled = true, WeaponSet1 = true, WeaponSet2 = true, WeaponSet3 = true }
	function standing(tag, db, enemy, deep)
		local vars = {}
		for _, v in ipairs(tag.varList or { tag.var or tag.stat }) do if type(v) == "string" and not SKIP[v] then vars[#vars + 1] = v end end
		if #vars == 0 then return end
		local kind = (tag.type == "Condition" or tag.type == "ActorCondition") and "Condition" or tag.type:find("Multiplier") and "Multiplier" or "Stat"
		local names, main, of = {}, build.calcsTab.mainEnv.player.mainSkill, enemy and build.calcsTab.mainEnv.enemyDB or build.calcsTab.mainEnv.modDB
		for i, v in ipairs(vars) do
			local charge = v:match("^Removable(%a+)Charge$")
			names[i] = charge and "consumed " .. (charge:find("^[AEIOU]") and "an " or "a ") .. charge .. " Charge" or spoken(v)
		end
		local c = { text = (enemy and "the enemy: " or "you: ") .. (tag.neg and "not " or "") .. table.concat(names, " or ") .. (tag.type:find("Threshold") and tonumber(tag.threshold) and " " .. tag.threshold .. (tag.upper and " or less" or " or more") or ""), sure = false }
		-- PoB's own evaluation, for the main skill
		local fine, value = pcall(db.EvalMod, db, { name = "Studio", type = "BASE", value = 1, flags = 0, keywordFlags = 0, source = "Studio", tag }, main and main.skillCfg)
		c.on = fine and type(value) == "number" and value ~= 0
		if kind == "Stat" then c.sure = c.on; return c end
		if tag.neg then
			-- "not recently": true as long as nobody says otherwise, except what the hands hold
			c.sure = c.on
			for _, v in ipairs(vars) do if not v:find("^Using%a*[^k]$") and v ~= "DualWielding" then c.sure = false end end
			return c
		end
		for _, v in ipairs(vars) do
			local now = kind == "Condition" and of:GetCondition(v, main and main.skillCfg) or kind == "Multiplier" and of:GetMultiplier(v, main and main.skillCfg) ~= 0
			c.way = c.way or wayTo(v, enemy)
			if c.on and (c.way or now and not v:find("^Removable") and holds(v, of, enemy, kind, deep)
				or main and main.skillCfg and main.skillCfg.skillCond and main.skillCfg.skillCond[v]) then c.sure = true end
		end
		return c
	end
	function conditionsOf(n)
		doings()
		if known[n.id] then return known[n.id] end
		local out, seen = array({}), {}
		for _, m in ipairs(n.modList or {}) do
			for _, tag in ipairs(m) do
				if (tag.type == "Condition" or tag.type == "ActorCondition" or tag.type == "Multiplier" or tag.type == "MultiplierThreshold" or tag.type == "StatThreshold") and (not tag.actor or tag.actor == "enemy") then
					local enemy = tag.actor == "enemy"
					local c = standing(tag, build.calcsTab.mainEnv.modDB, enemy, 1)
					if c and not seen[c.text] then seen[c.text] = true; out[#out + 1] = c end
				end
			end
		end
		known[n.id] = out
		return out
	end

	-- The numbers of f with one option of the config changed; the build stays as it is
	local function with(id, value, f)
		local tab = build.configTab
		local was = tab.input[id]
		tab.input[id] = value
		tab:BuildModList()
		local ok, r = pcall(function() return f((build.calcsTab.calcs.getMiscCalculator(build))) end)
		tab.input[id] = was
		tab:BuildModList()
		if not ok then error(r, 0) end
		return r
	end
	-- Who brings Rage, not who raises its maximum
	local function rages(t) return t:find("%f[%a]gains? %d+ rage%f[%A]") or t:find("%f[%a]grants? %d+ rage%f[%A]") or t:find("regenerates? [%d%.]+ rage%f[%A]") end
	-- Options left off, or too low, that this build can bring about
	function configHints(measure)
		local out, set, now = array({}), build.configTab.input, build.calcsTab.mainOutput or {}
		local function add(id, kind, ways, value)
			local h = option(options()[id])
			h.kind, h.ways = kind, ways
			if measure then h.before, h.after = pick(now), with(id, value, function(calc) return pick(calc({})) end) end
			out[#out + 1] = h
			return h
		end
		if options().conditionEnemyArmourBroken and not set.conditionEnemyArmourBroken and (tonumber(set.multiplierArmourBreak) or 0) == 0 then
			local ways = who(breaks)
			if #ways > 0 then add("conditionEnemyArmourBroken", "armour_broken", ways, true).used_up_by = who(function(t) return t:find("consumes? [%a ]-broken armour") end) end
		end
		-- At the maximum exactly the numbers are right, but whatever raises the maximum still seems to give nothing
		local rage, most = tonumber(set.multiplierRage) or 0, tonumber(now.MaximumRage) or 0
		if options().multiplierRage and most > 0 and rage <= most then
			local ways = who(rages)
			if #ways > 0 then
				local suggest = math.max(200, math.ceil(most / 100) * 100 + 100)
				local h = add("multiplierRage", "rage_below_max", ways, suggest)
				h.value, h.max, h.suggest = rage, most, suggest
			end
		end
		-- "while Leeching Life" waits for an option of its own, which sets Leeching too
		local db = build.calcsTab.mainEnv and build.calcsTab.mainEnv.modDB
		for _, l in ipairs({ { "Life", "conditionLeechingLife" }, { "Mana", "conditionLeechingMana" }, { "EnergyShield", "conditionLeechingEnergyShield" } }) do
			local v = options()[l[2]]
			local rate = math.max(tonumber(now[l[1] .. "LeechRateTotal"]) or 0, tonumber(now[l[1] .. "LeechAmountTotal"]) or 0, tonumber(now[l[1] .. "LeechRate"]) or 0)
			if v and not set[l[2]] and rate > 0 and not db:Flag(nil, "Condition:Leeching" .. l[1]) and (matters(v) or matters(options().conditionLeeching) and not db:Flag(nil, "Condition:Leeching")) then
				add(l[2], "leeching", who(function(t) return t:find("%f[%a]leech%f[%A]") or t:find("%f[%a]leeche?s?%f[%A]") and not t:find("increased") end), true)
				break
			end
		end
		return out
	end
	-- What taking the item out of a slot costs in Rage. PoB takes Rage from the config, so no number shows it
	local function rageLost(slotName, item)
		local s = slotCalled(slotName)
		local old = s and build.itemsTab.items[s.selItemId or 0]
		if not old then return end
		local function lines(it) local out = array({}); for _, l in ipairs(it and itemLines(it) or {}) do if rages(clean(l):lower()) then out[#out + 1] = clean(l) end end return out end
		local had = lines(old)
		if #had == 0 or #lines(item) > 0 then return end
		local name, others = clean(old.title or old.name), array({})
		for _, from in ipairs(who(rages)) do if from ~= name then others[#others + 1] = from end end
		return { item = name, lines = had, others = others }
	end
	local GRANTS = { { "onslaught", "buffOnslaught" }, { "arcane surge", "buffArcaneSurge" }, { "adrenaline", "buffAdrenaline" }, { "unholy might", "buffUnholyMight" }, { "phasing", "buffPhasing" }, { "consecrated ground", "conditionOnConsecratedGround" },
		{ "power charge", "usePowerCharges" }, { "frenzy charge", "useFrenzyCharges" }, { "endurance charge", "useEnduranceCharges" } }
	-- The option a line's effect waits for, nil when it gives nothing of the kind
	local function optionFor(line)
		for _, s in ipairs(sentences(line, "", {})) do for _, g in ipairs(GRANTS) do if options()[g[2]] and gives(s.text, g[1]) then return g[2] end end end
	end
	-- For each slot: what the item gives that PoB counts by an option of the config, never by the item. after is with the item
	-- worn and the option ticked. An option that changes no number is left out
	function needsConfig(item, names, measured)
		local out, seen, wildwood = {}, {}, charmSource()
		for _, name in ipairs(names) do out[name] = array({}) end
		-- One row for an option, whichever lines ask for it
		local function look(line, via)
			local id = optionFor(line)
			if not id then return end
			if not seen[id] then seen[id] = {}; seen[#seen + 1] = id end
			table.insert(seen[id], { line = line, via = via })
		end
		local function measure(id, lines)
			local line, via = {}, nil
			for i, l in ipairs(lines) do line[i], via = l.line, via or l.via end
			line = table.concat(line, "; ")
			local on = build.configTab.input[id] and true or false
			-- What a kill gives, PoB also counts while enemies are killed
			local kill = line:lower():find("on kill") and not build.configTab.input.conditionKilledRecently and "conditionKilledRecently" or nil
			local function row() local r = option(options()[id]); r.on, r.value, r.line, r.via, r.also = on, nil, line, via, kill; return r end
			if on then for _, name in ipairs(names) do table.insert(out[name], row()) end return end
			with(id, true, function(calc)
				for _, name in ipairs(names) do
					local after, moved = pick(calc({ repSlotName = name, repItem = item })), false
					for k, v in pairs(after) do if math.abs(v - (measured[name][k] or 0)) > 0.005 then moved = true end end
					if moved then local r = row(); r.after = after; table.insert(out[name], r) end
				end
			end)
		end
		for _, l in ipairs(itemLines(item)) do look(l) end
		if wildwood and item.base and item.base.type == "Charm" then
			for _, l in ipairs(charmGrants(isUnique(item) and item.title or item.baseName)) do look(l.text, wildwood) end
		end
		for _, id in ipairs(seen) do measure(id, seen[id]) end
		return out
	end
	M.describe = { option_for = optionFor, rage_lost = rageLost, item = describeItem }
end
for k, v in pairs({ groups = describeGroups, items = describeItems, weapons = describeWeapons, empty_hands = describeEmptyHands, sets = describeSets, charms = describeCharms, affinities = describeAffinities, gem_conflicts = gemConflicts, config = describeConfig,
	conditions = conditionsOf, config_hints = configHints, needs_config = needsConfig }) do M.describe[k] = v end
-- ---------- quests
-- The permanent rewards of quests are free passives beside the tree (since the tree of 1.0): some fixed, some one of several.
-- A build that ticks none of them reads lower than the character, so the player is told; which quests are done, only they know.
do
	-- Where each comes from and the level of the area, by the end of the passive's stringId: the tree does not say (table of
	-- pob-verdict, see LICENSE-pob-verdict). Those of the endgame are not in it
	local FROM = {
		CroneDropUsed = { "Act 1", "Clearfell", 2 }, SpiritDraught1Used = { "Act 1", "Freythorn", 11 }, ManorGargoyleUsed = { "Act 1", "Ogham Manor", 15 },
		Medallion = { "Act 2", "Valley of the Titans", 26 }, KinarhaShrineActivated = { "Act 2", "Spires of Deshar", 30 },
		SnakeLadyPotion = { "Act 3", "Venom Crypts", 35 }, SpiritDraught2Used = { "Act 3", "Azak Bog", 36 }, SoulCoreConsumableUsed = { "Act 3", "Jiquani's Machinarium", 37 },
		NavaliCorpseActivated = { "Act 4", "Eye of Hinekora", 51 }, Act4Totem = { "Act 4", "Eye of Hinekora", 51 }, JusticeScaleActive = { "Act 4", "Abandoned Prison", 51 },
		Tattoo1 = { "Act 4", "Halls Of The Dead", 52 }, Tattoo2 = { "Act 4", "Halls Of The Dead", 52 }, Tattoo3 = { "Act 4", "Halls Of The Dead", 52 },
		["WaterWheelVial-TitansHeadUsed"] = { "Interlude 2", "Khari Crossing", 61 }, GemcrustSkullUsed = { "Interlude 3", "Kriar Village", 61 },
	}
	local function text(lines) local out = {}; for i, l in ipairs(lines or {}) do out[i] = clean(l) end return table.concat(out, ", ") end
	local function rewards()
		local out = array({})
		for id, t in pairs(build.spec.tree.nodes) do
			local n = t.isQuestReward and build.spec.nodes[id]
			if n then
				local from = FROM[(tostring(t.stringId):gsub("^QuestFlagRewardPassive", ""):gsub("_+$", ""))] or {}
				local r = { id = id, name = clean(t.dn or t.name), act = from[1], area = from[2], level = from[3], taken = n.alloc and true or false }
				if t.options then
					local was = build.spec.hashOverrides[id]
					r.options, r.effect = array({}), n.alloc and was and was.variantEffectId or nil
					for i, o in ipairs(t.options) do r.options[i] = { effect = o.effectId, text = text(o.stats or o.sd) } end
				else r.text = text(t.sd or t.stats) end
				out[#out + 1] = r
			end
		end
		table.sort(out, function(a, b) if (a.level or 101) ~= (b.level or 101) then return (a.level or 101) < (b.level or 101) end return a.id < b.id end)
		return out
	end
	-- missing: those of the areas up to the character's level. Nil on a tree without them
	function M.describe.quest_rewards()
		local list, taken, missing = rewards(), 0, 0
		if #list == 0 then return end
		for _, r in ipairs(list) do if r.taken then taken = taken + 1 elseif r.level and r.level <= build.characterLevel then missing = missing + 1 end end
		return { taken = taken, missing = missing }
	end
	function M.quests(a)
		need()
		local list, known = rewards(), {}
		if #list == 0 then fail("This passive tree (" .. tostring(build.spec.treeVersion) .. ") has no quest rewards on it: convert the tree first") end
		if not a.set then return { level = build.characterLevel, rewards = list } end
		if not next(a.set) then fail("Give the quest rewards to set") end
		for _, r in ipairs(list) do known[r.id] = r end
		return change(function()
			local spec = build.spec
			setAttribute()
			spec.allocMode = 0
			for id, want in pairs(a.set) do
				local r = known[tonumber(id) or -1] or fail("There is no quest reward " .. tostring(id))
				local n = node(r.id)
				if want == false then drop(n)
				else
					if r.options then
						local fits = false
						for _, o in ipairs(r.options) do fits = fits or o.effect == want end
						if not fits or not spec:SwitchVariantNode(r.id, want) then fail(r.name .. " is a choice: give the effect of one of its options") end
					elseif want ~= true then fail(r.name .. " is true or false") end
					take(n)
				end
			end
			spec:BuildAllDependsAndPaths()
		end)
	end
end

-- There are no unique Prospero's Coins: the best pairs of prefix and suffix instead. Each mod is tried alone first, then
-- the strongest with each other; with a query, the mods it names with the strongest of the other kind
-- "Bonded:" lines of runes and idols, in the order PoB shows them: which work now, and why the others do not
function M.describe.bonded(item)
	local out, env = array({}), build.calcsTab.mainEnv
	local all = env and env.modDB:Flag(nil, "CanUseBonded") or false
	for _, l in ipairs(item.runeModLines or {}) do
		if l.line:find("^Bonded:") then
			local idols = item.socketedIdolsUseBondedModifiers
			local on = l.bonded and (all or idols and l.augmentType == "Idol" and not l.fromIdolUnlockSource) or false
			out[#out + 1] = { text = clean(l.line), active = on, counted = on and l.modList and #l.modList > 0 and not l.extra or nil,
				why = not on and (not idols and "locked" or l.augmentType == "Idol" and "own_idol" or "rune") or nil }
		end
	end
	return out
end
-- Uniques that drop with some mods of a pool (Morior Invictus): one place for each, with what it can hold today.
-- PoB keeps old versions of the item in the same lists; they are no choice
local function choicePlaces(item)
	local out = {}
	if not item.variantList then return out end
	local function old(id) local n = item.variantList[id] or "" return n == "Current" or n:find("^Pre ") ~= nil or n:find("%(Pre ") ~= nil end
	local function place(id, ids, set)
		local p = { id = id, options = array({}), set = set }
		for _, v in ipairs(ids) do
			local text = {}
			for _, l in ipairs(item.explicitModLines) do
				if l.variantList and l.variantList[v] and l.line ~= "" and (not l.versionList or l.versionList[item.selectedVersion]) then text[#text + 1] = clean(l.line) end
			end
			if not old(v) or v == id then p.options[#p.options + 1] = { id = v, text = #text > 0 and table.concat(text, " / ") or clean(item.variantList[v]) } end
		end
		if #p.options > 1 then out[#out + 1] = p end
	end
	if item:HasVariantGroups() then
		for g in pairsSortByKey(item.variantGroups) do place(item.variantGroupSelections[g], item:GetVariantGroupOptions(g, false), function(it, v) it.variantGroupSelections[g] = v end) end
		return out
	end
	local ids = {}
	for i in ipairs(item.variantList) do ids[i] = i end
	for i = 0, 5 do
		local n = i == 0 and "" or "Alt" .. (i == 1 and "" or i)
		if (i == 0 or item["has" .. n:gsub("Alt", "AltVariant")]) then
			local field = i == 0 and "variant" or "variantAlt" .. (i == 1 and "" or i)
			local id = item[field]
			local name = id and item.variantList[id] or ""
			-- The place that holds the version of the item
			if id and name ~= "Current" and not name:find("^Pre ") then place(id, ids, function(it, v) it[field] = v end) end
		end
	end
	return out
end
function M.describe.choices(item)
	local out = array({})
	for i, p in ipairs(choicePlaces(item)) do out[i] = { id = p.id, options = p.options } end
	return out
end
function M.describe.choose(item, ids)
	local places, used = choicePlaces(item), {}
	if #ids ~= #places then fail("This item has " .. #places .. " mods to choose") end
	for i, p in ipairs(places) do
		local fine = false
		for _, o in ipairs(p.options) do fine = fine or o.id == ids[i] end
		if not fine then fail("There is no choice " .. tostring(ids[i]) .. " in place " .. i) end
		if used[ids[i]] and not item.allowDuplicateVariants then fail("A mod can be chosen only once") end
		used[ids[i]] = true
	end
	for i, p in ipairs(places) do p.set(item, ids[i]) end
	item:BuildAndParseRaw()
end
-- A unique whose mods count the filled sockets is nothing with empty ones: the runes worn in the slot now go in, then
-- plain ones, with the mods of its pool that do most for this build, taken one after the other
function M.describe.filled(unique, slot, goal, calc)
	local per = false
	for _, l in ipairs(unique.explicitModLines) do per = per or l.line:lower():find("per socket filled", 1, true) ~= nil end
	if not per then return end
	local item, on, known, used = copyOf(unique), build.itemsTab.items[slot.selItemId or 0], {}, {}
	for _, r in ipairs(build.itemsTab:GetValidRunesForItem(item)) do known[r.name] = r end
	local want = {}
	for i = 1, on and on.itemSocketCount or 0 do if on.runes[i] and on.runes[i] ~= NONE then want[#want + 1] = on.runes[i] end end
	for i = 1, item.itemSocketCount or 0 do want[#want + 1] = "Greater Iron Rune" end
	local runes = array({})
	for _, n in ipairs(want) do
		if #runes < (item.itemSocketCount or 0) and known[n] and not (known[n].limit and (used[n] or 0) >= known[n].limit) then runes[#runes + 1], used[n] = n, (used[n] or 0) + 1 end
	end
	for i, n in ipairs(runes) do item.runes[i] = n end
	item:UpdateRunes(); item:BuildAndParseRaw()
	local first, second = "CombinedDPS", "TotalEHP"
	if goal == "ehp" then first, second = second, first end
	local places, taken, mods = choicePlaces(item), {}, array({})
	for k, p in ipairs(places) do
		local best
		for _, o in ipairs(p.options) do
			if not taken[o.id] then
				local it = copyOf(item)
				-- The places still open hold the same mod, which counts once
				for j = k, #places do places[j].set(it, o.id) end
				it:BuildAndParseRaw()
				local v = pick(calc({ repSlotName = slot.slotName, repItem = it }))
				local x, y = v[first] or 0, v[second] or 0
				if not best or x > best.x or x == best.x and y > best.y then best = { x = x, y = y, id = o.id, text = o.text } end
			end
		end
		taken[best.id], mods[k] = true, best.text
		p.set(item, best.id)
	end
	item:BuildAndParseRaw()
	return item, { runes = runes, mods = mods }
end
function M.describe.coins(slot, a)
	local calc, base, blank = build.calcsTab:GetMiscCalculator(), pick(build.calcsTab.mainOutput), newItem({ base = "Prospero's Coin" })
	local q, alone, rows, seen = (a.query or ""):lower(), { Prefix = {}, Suffix = {} }, array({}), {}
	local function coin(ids)
		local item = copyOf(blank)
		setMods(item, ids)
		return item, pick(calc({ repSlotName = slot.slotName, repItem = item }))
	end
	for _, f in pairs(bestTiers(blank, {}, function(mod) return alone[mod.type] ~= nil end)) do
		local ok, _, p = pcall(coin, { f.id })
		if ok then table.insert(alone[f.mod.type], { id = f.id, group = f.mod.group, name = f.id, hit = clean(table.concat(f.mod, "\n")):lower():find(q, 1, true), dps = p.CombinedDPS or 0, ehp = p.TotalEHP or 0 }) end
	end
	local function pair(x, y)
		local key = x.id .. "+" .. y.id
		if seen[key] or x.group == y.group then return end
		seen[key] = true
		local ok, item, p = pcall(coin, { x.id, y.id })
		if not ok then return end
		local mods, dead = array({}), array({})
		for i, l in ipairs(item.explicitModLines) do
			mods[i] = clean(itemLib.applyRange(l.line, l.range or 0.5, l.valueScalar))
			if l.extra or not l.modList or #l.modList == 0 then dead[#dead + 1] = mods[i] end
		end
		rows[#rows + 1] = { text = item:BuildRaw(), name = item.baseName, base = item.baseName, type = item.type, rarity = item.rarity, level = 0, mods = mods, not_counted = dead, dps = p.CombinedDPS or 0, ehp = p.TotalEHP or 0, worse = broken(p, base), runs_out = M.describe.runs_out(p, base) }
	end
	for _, list in pairs(alone) do table.sort(list, better(a.goal)) end
	if q == "" then
		for i = 1, math.min(7, #alone.Prefix) do for k = 1, math.min(8, #alone.Suffix) do pair(alone.Prefix[i], alone.Suffix[k]) end end
	else
		for kind, list in pairs(alone) do
			local other, hits = alone[kind == "Prefix" and "Suffix" or "Prefix"], 0
			for _, x in ipairs(list) do
				if x.hit and hits < 10 then
					hits = hits + 1
					for k = 1, math.min(3, #other) do if kind == "Prefix" then pair(x, other[k]) else pair(other[k], x) end end
				end
			end
		end
	end
	local by = better(a.goal)
	table.sort(rows, function(x, y) if x.dps ~= y.dps or x.ehp ~= y.ehp then return by(x, y) end return x.text < y.text end)
	return { slot = slot.slotName, dps = base.CombinedDPS or 0, ehp = base.TotalEHP or 0, total = #rows, prefixes = #alone.Prefix, suffixes = #alone.Suffix, results = rows }
end
-- Whether the build can keep going, what it lacks to use what it wears, the hit that kills it first, and PoB's own warnings
function M.describe.upkeep()
	local o, lacks, weakest = build.calcsTab.mainOutput, array({})
	for _, k in ipairs({ "Str", "Dex", "Int" }) do
		local have, need, by = num(o[k]) or 0, num(o["Req" .. k]) or 0, o["Req" .. k .. "Item"] or {}
		if need > have then
			lacks[#lacks + 1] = { attribute = k, have = have, need = need, by = by.source == "Item" and by.sourceItem and clean(by.sourceItem.name) or by.source == "Gem" and by.sourceGem and clean(by.sourceGem.nameSpec) or by.source }
		end
	end
	for _, k in ipairs({ "Physical", "Fire", "Cold", "Lightning", "Chaos" }) do
		local hit = num(o[k .. "MaximumHitTaken"])
		if hit and (not weakest or hit < weakest.amount) then weakest = { type = k, amount = hit } end
	end
	local warnings = array({})
	for i, line in ipairs(build.controls.warnings.lines or {}) do warnings[i] = clean(line) end
	return { pools = poolsOf(o), lacks = lacks, weakest_hit = weakest, warnings = warnings }
end
-- The minion of the main skill; nothing for a skill without one. unknown: PoB has no numbers for it
function M.describe.minion()
	local env = build.calcsTab.mainEnv
	local main = env and env.player.mainSkill
	if not main then return nil end
	local minion, out = main.minion, env.player.output
	if not minion or not out.Minion then
		return main.skillTypes[SkillType.CreatesMinion] and { name = label(build.mainSocketGroup), unknown = true } or nil
	end
	local o, skills, chosen = out.Minion, array({}), 1
	for i, s in ipairs(minion.activeSkillList or {}) do
		skills[i] = clean(s.activeEffect.grantedEffect.name)
		if s == minion.mainSkill then chosen = i end
	end
	local limit = (out.ActiveMinionLimit or 0) > 0 and num(out.ActiveMinionLimit) or nil
	local count = limit or (build.calcsTab.calcs.getActiveSkillCount(main))
	return { name = clean(minion.minionData.name), count = count, limit = limit, dps = num(o.CombinedDPS) or 0, total = num((o.CombinedDPS or 0) * count), life = num(o.Life), ehp = num(o.TotalEHP), energy_shield = num(o.EnergyShield),
		fire = num(o.FireResist), cold = num(o.ColdResist), lightning = num(o.LightningResist), chaos = num(o.ChaosResist), revive = num(out.MinionRevivalSpeed), skills = skills, skill = chosen }
end
-- The pools that would be empty within a minute, and sooner than before
function M.describe.runs_out(after, before)
	local list = array({})
	for _, pool in ipairs({ "Mana", "Life", "EnergyShield" }) do
		local a, b = after[pool .. "Lasts"], before[pool .. "Lasts"]
		if a and a < 60 and (not b or a < b * 0.95) then list[#list + 1] = { pool = pool, before = b, after = a } end
	end
	return #list > 0 and list or nil
end
-- The whole panel at the left of PoB, as it shows it: label and value, a title without a value
function M.numbers()
	need()
	local rows, out = array({}), build.calcsTab.mainOutput
	-- PoB's own number while it draws, without the minion's in the player's
	local sum = out.CombinedDPS
	if out.StudioMinionDPS then out.CombinedDPS = sum - out.StudioMinionDPS end
	build:RefreshStatList()
	out.CombinedDPS = sum
	for _, l in ipairs(build.controls.statBox.list) do
		if l[1] then rows[#rows + 1] = { label = clean(l[1]):gsub(":%s*$", ""), value = l[2] and clean(l[2]) or nil } end
	end
	return { rows = rows, skill = label(build.mainSocketGroup) }
end

-- ---------- Pale Sovereign's Demand: every affinity with the gear worn, and what to change for the next bonus of one
do
	local TIERS = { "Lesser", "Moderate", "Greater" }
	local function pale(names)
		local lines = {}
		for i, n in ipairs(names) do lines[i] = "Grants " .. n end
		return (readItem({ text = "Rarity: UNIQUE\nPale Sovereign's Demand\nDiamond\nLimited to: 1\nImplicits: 0\n" .. table.concat(lines, "\n") }))
	end
	-- As PoB counts them: implicit and explicit lines, not runes or enchants
	local function tagsOf(item)
		local out = {}
		for _, k in ipairs({ "implicitModLines", "explicitModLines" }) do
			for _, l in ipairs(item[k] or {}) do if item:CheckModLineVariant(l) then for _, t in ipairs(l.modTags or {}) do out[t] = true end end end
		end
		return out
	end
	-- What breaks nothing first
	local function soundFirst(first)
		return function(x, y)
			if (#x.worse == 0) ~= (#y.worse == 0) then return #x.worse == 0 end
			return first(x, y)
		end
	end
	local function numbers(out) return { dps = out.CombinedDPS or 0, ehp = out.TotalEHP or 0 } end
	-- The skills the player uses, and those chosen to rank by: DPS is then their geometric mean, so that a gain of 1% of one
	-- counts as much as 1% of another. Defences are always those of the main skill
	local ranked, shown
	local function dpsWith(i, run)
		local was = build.mainSocketGroup
		build.mainSocketGroup = i
		local ok, out = pcall(run, true)
		build.mainSocketGroup = was
		if not ok then error(out, 0) end
		return num(out.CombinedDPS) or 0
	end
	-- run(skip): PoB's numbers of something tried; skip leaves out EHP
	local function many(run)
		local out, sum = pick(run()), 0
		if not ranked then return out end
		for _, i in ipairs(ranked) do sum = sum + math.log(math.max(i == build.mainSocketGroup and out.CombinedDPS or dpsWith(i, run), 1e-6)) end
		out.CombinedDPS = math.exp(sum / #ranked)
		return out
	end
	local function drawn() local _, out = build.calcsTab.calcs.getMiscCalculator(build); return out end
	local function bySkill(run)
		local out = array({})
		for i, x in ipairs(shown) do out[i] = { group = x.group, skill = x.skill, dps = dpsWith(x.group, run) } end
		return out
	end
	local function trying(calc, slot, item) return function(skip) return calc({ repSlotName = slot, repItem = item }, nil, nil, skip) end end
	-- Starts a comparison: gives the skills with their DPS now, and the numbers to compare with
	local function choose(a)
		local main, chosen = build.mainSocketGroup, {}
		ranked, shown = nil, array({})
		for _, i in ipairs(a.skills or {}) do group(i); chosen[i] = true end
		if not next(chosen) then chosen[main] = true end
		for i, g in ipairs(build.skillsTab.socketGroupList) do
			local supported = false
			for _, gem in ipairs(g.gemList) do supported = supported or gem.enabled ~= false and (effect(gem) or {}).support end
			if chosen[i] or i == main or g.enabled ~= false and supported and #(g.displaySkillList or {}) > 0 then
				local dps = dpsWith(i, drawn)
				build.mainSocketGroup = i
				local set = build.skillsTab:GetSocketGroupWeaponSet()
				build.mainSocketGroup = main
				if chosen[i] and a.skills and dps <= 0 then fail((label(i) or "This skill") .. " does no damage in PoB, so nothing can be ranked by it") end
				if dps > 0 or i == main then shown[#shown + 1] = { group = i, skill = label(i), weapon_set = set, dps = dps, ranked = chosen[i] or false } end
			end
		end
		if a.skills and next(chosen) and not (chosen[main] and not next(chosen, next(chosen))) then
			ranked = {}
			for i in pairs(chosen) do ranked[#ranked + 1] = i end
			table.sort(ranked)
		end
		return shown, ranked and many(drawn) or pick(build.calcsTab.mainOutput)
	end
	local function skillSet() return build.calcsTab.mainEnv.weaponSet end

	-- All 97 in the socket, one at a time; then the best of each tier together, each changed for others while that helps
	local function compare(slot, goal, dbs, base, detail, worn)
		local calc, rows, first = build.calcsTab:GetMiscCalculator(), array({}), better(goal)
		local function measure(names) local item = pale(names); local out = many(trying(calc, slot.slotName, item)); return numbers(out), out, item end
		local on = {}
		for _, a in ipairs(worn) do on[a.name:lower()] = true end
		for key in pairs(build.data.affinities) do
			local title = key:gsub("(%a)([%w']*)", function(x, y) return x:upper() .. y end)
			local r, _, item = measure({ title })
			local d = describeAffinity(affinitiesOf(item)[1] or fail("PoB cannot read " .. title), dbs, slot.slotName, nil, nil)
			r.name, r.tag, r.tier, r.worn, r.items, r.on, r.not_counted = title, d.tag, title:match("^%a+"), on[key] or false, d.counts[skillSet()].items, 0, 0
			for _, l in ipairs(d.lines) do
				if l.needs <= r.items then r.on = r.on + 1; if l.status == "not_counted" then r.not_counted = r.not_counted + 1 end
				elseif not r.next then r.next = { needs = l.needs, text = l.text, counted = l.status ~= "not_counted" } end
			end
			if detail then r.lines = d.lines end
			rows[#rows + 1] = r
		end
		table.sort(rows, first)
		local tiers, start, mine = { {}, {}, {} }, {}, {}
		for t, tier in ipairs(TIERS) do
			for _, r in ipairs(rows) do if r.tier == tier then table.insert(tiers[t], r.name) end end
			start[t] = tiers[t][1]
			for _, a in ipairs(worn) do if a.name:find("^" .. tier) then mine[t] = a.name end end
		end
		local tried = {}
		local function trio(names)
			local key = table.concat(names, "/")
			if not tried[key] then
				local r, out, item = measure(names)
				r.name, r.names, r.text, r.worse = key, array({ names[1], names[2], names[3] }), item:BuildRaw(), broken(out, base)
				tried[key] = r
			end
			return tried[key]
		end
		local function search(order)
			local best = trio(start)
			local function attempt(try) local r = trio(try); if order(r, best) then best = r; return true end end
			if mine[1] and mine[2] and mine[3] then attempt(mine) end
			for _ = 1, 3 do
				local moved = false
				for t = 1, 3 do
					for i = 1, math.min(6, #tiers[t]) do
						local try = { best.names[1], best.names[2], best.names[3] }
						try[t] = tiers[t][i]
						moved = attempt(try) or moved
					end
				end
				if not moved then break end
			end
			return best
		end
		local r, safe = search(first), search(soundFirst(first))
		for _, x in ipairs({ r, safe }) do
			local item = pale(x.names)
			x.by_skill, x.rage_lost = x.by_skill or bySkill(trying(calc, slot.slotName, item)), M.describe.rage_lost(slot.slotName, item)
		end
		return rows, r, #safe.worse == 0 and safe or nil, numbers(many(trying(calc, slot.slotName, pale({}))))
	end

	-- The build as it would be with that many items of the tag, without saying which
	local function withItems(tag, more)
		local list = build.configTab.modList
		list:NewMod("Multiplier:AffinityItem" .. tag, "BASE", more, "Studio")
		local ok, r = pcall(function() local r = numbers(many(drawn)); r.by_skill = bySkill(drawn); return r end)
		table.remove(list)
		if not ok then error(r, 0) end
		return r
	end

	-- The affixes of an item: those chosen here, or found again by the lines of a copied one
	local function affixesOf(item)
		local out, used = {}, { Prefix = 0, Suffix = 0 }
		if item.crafted then
			for _, list in ipairs({ "prefixes", "suffixes" }) do
				for i = 1, limitOf(item, list) do
					local mod = item[list][i] and item.affixes[item[list][i].modId]
					if mod then out[#out + 1] = { mod = mod, list = list, at = i, text = modText(mod, item[list][i].range) }; used[mod.type] = used[mod.type] + 1 end
				end
			end
			return out, used, false
		end
		local has, whole, unknown = {}, {}, false
		for _, k in ipairs({ "implicitModLines", "explicitModLines" }) do for _, l in ipairs(item[k]) do has[shape(l.line)] = true end end
		for i, l in ipairs(item.explicitModLines) do
			local mod, text = modOf(item, l.line, has), clean(itemLib.applyRange(l.line, l.range or 0.5, l.valueScalar))
			if not mod or not used[mod.type] then unknown = true
			elseif whole[mod] then table.insert(whole[mod].lines, i); whole[mod].text = whole[mod].text .. " / " .. text
			else
				local x = { mod = mod, lines = { i }, text = text, fixed = l.fractured }
				out[#out + 1], used[mod.type] = x, used[mod.type] + 1
				if #mod > 1 then whole[mod] = x end
			end
		end
		return out, used, unknown
	end
	local function changed(item, off, f)
		local it = copyOf(item)
		if item.crafted then
			local list = f.mod.type == "Prefix" and "prefixes" or "suffixes"
			local at = off and off.at
			for i = 1, limitOf(item, list) do if not at and not item.affixes[item[list][i] and item[list][i].modId] then at = i end end
			it[list][at] = { modId = f.id, range = 0.5 }
			it:Craft()
			return it
		end
		for i = #(off and off.lines or {}), 1, -1 do table.remove(it.explicitModLines, off.lines[i]) end
		for _, line in ipairs(f.mod) do it.explicitModLines[#it.explicitModLines + 1] = { line = itemLib.applyRange(line, 0.5), modTags = f.mod.modTags or {} } end
		it:BuildAndParseRaw()
		return it
	end

	local function reach(a, x, dbs, base)
		local tab, tag, set, calc = build.itemsTab, x.tag, skillSet(), build.calcsTab:GetMiscCalculator()
		local worn, first, items = describeAffinities(), better(a.goal), {}
		if not a.items and #x.next == 0 then fail(x.name .. " gives every bonus it has already") end
		local res = { name = x.name, tag = tag, items = x.items, next = x.next, aim = a.items or x.next[1].needs, have = array({}), lacking = array({}), changes = array({}) }
		if res.aim <= x.items then fail(x.name .. " already has " .. x.items .. " items: nothing to reach") end
		if res.aim > 7 then fail("An affinity has 7 bonuses at most") end
		-- Bonuses that stop, in every weapon set, when the tags of the item in a slot change
		local function lost(slot, old, new)
			local out = array({})
			for _, w in ipairs(worn) do
				local change = (new[w.tag] and 1 or 0) - (old[w.tag] and 1 or 0)
				if change < 0 then
					for _, l in ipairs(w.lines) do
						for _, s in ipairs(l.active_sets) do
							local n = w.counts[s].items
							if (not slot.weaponSet or slot.weaponSet == s) and n + change < l.needs then out[#out + 1] = { text = l.text, affinity = w.name, tag = w.tag, set = s, needs = l.needs, items = n + change } end
						end
					end
				end
			end
			return out
		end
		for _, s in ipairs(tab.orderedSlots) do
			local item = tab.items[s.selItemId or 0]
			local counts = not s.nodeId and not s.parentSlot and (not s.weaponSet or s.weaponSet == set) and not s.slotName:find("Flask") and not s.slotName:find("Charm") and not s.slotName:find("Jewel")
			if counts and (item or not s.slotName:find("^Weapon") and not s.slotName:find("^Arm %d") and not s.slotName:find("^Leg %d")) and (s.weaponSet or s:IsShown()) then
				local old = item and tagsOf(item) or {}
				local title = item and clean(item.title or item.name) or nil
				if old[tag] then res.have[#res.have + 1] = { slot = s.slotName, item = title }
				else
					local unique = item and isUnique(item)
					local why = not item and "empty" or unique and "unique" or (item.corrupted or item.mirrored) and "corrupted" or not item.affixes and "no_mods" or nil
					res.lacking[#res.lacking + 1] = { slot = s.slotName, item = title, fixed = why }
					local rows = {}
					local function row(it, more)
						local ok, out = pcall(many, trying(calc, s.slotName, it))
						if not ok or not tagsOf(it)[tag] or (out.CombinedDPS or 0) <= 0 and (base.CombinedDPS or 0) > 0 then return end
						local n = numbers(out)
						more.slot, more.dps, more.ehp, more.worse, more.lost, more.item, more.text = s.slotName, n.dps, n.ehp, broken(out, base), lost(s, old, tagsOf(it)), title, not more.unique and it:BuildRaw() or nil
						more.rage_lost, items[more] = M.describe.rage_lost(s.slotName, it), it
						rows[#rows + 1] = more
					end
					if not why then
						local on, used, unknown = affixesOf(item)
						local limit = item.rarity == "MAGIC" and 1 or 3
						-- off: the affix that goes. None when there is room
						local function look(off, kind)
							local groups, tags = {}, {}
							for _, o in ipairs(on) do if o ~= off then groups[o.mod.group or o.mod] = true; for _, t in ipairs(o.mod.tags or {}) do tags[t] = true end end end
							for _, f in pairs(bestTiers(item, tags, function(mod)
								if mod.type ~= kind or groups[mod.group] then return false end
								for _, t in ipairs(mod.modTags or {}) do if t == tag then return true end end
							end)) do
								row(changed(item, off, f), { kind = "mod", name = modText(f.mod), add = modText(f.mod), affix = kind, remove = off and off.text or nil, level = math.floor(f.mod.level * 0.8), key = f.id })
							end
						end
						for _, kind in ipairs({ "Prefix", "Suffix" }) do
							if used[kind] < limit and not unknown then look(nil, kind)
							else for _, o in ipairs(on) do if o.mod.type == kind and not o.fixed then look(o, kind) end end end
						end
					end
					for key, u in pairs(uniqueList()) do
						if not u.unreleased and tab:IsItemValidForSlot(u, s.slotName) and tagsOf(u)[tag] then
							row((readItem({ unique = key })), { kind = "unique", unique = key, name = clean(u.title or u.name), base = u.baseName, level = u.requirements and u.requirements.level or 0 })
						end
					end
					table.sort(rows, soundFirst(first))
					-- Each mod once, where it costs least, and the best few of each kind
					local seen, left = {}, { mod = 3, unique = 2 }
					for _, r in ipairs(rows) do
						if left[r.kind] > 0 and not (r.key and seen[r.key]) then
							seen[r.key or r.unique], left[r.kind], r.key = true, left[r.kind] - 1, nil
							r.by_skill = bySkill(trying(calc, s.slotName, items[r]))
							res.changes[#res.changes + 1] = r
						end
					end
				end
			end
		end
		table.sort(res.changes, function(p, q)
			if (#p.worse == 0) ~= (#q.worse == 0) then return #p.worse == 0 end
			if p.dps ~= q.dps or p.ehp ~= q.ehp or p.name ~= q.name then return first(p, q) end
			return p.slot < q.slot
		end)
		local short = res.aim - x.items
		if short > 1 then
			local chosen, taken = array({}), {}
			for _, c in ipairs(res.changes) do if #chosen < short and not taken[c.slot] then taken[c.slot] = true; chosen[#chosen + 1] = c end end
			if #chosen == short then
				local ids, skills = {}, nil
				local ok, out = pcall(dry, function()
					for i, c in ipairs(chosen) do
						local item = readItem(c.unique and { unique = c.unique } or { text = c.text })
						item.id = 900000 + i; ids[i] = item.id
						tab.items[item.id] = item
						slotCalled(c.slot):SetSelItemId(item.id)
					end
					recalc()
					local out = many(drawn)
					skills = bySkill(drawn)
					return out
				end)
				for _, id in ipairs(ids) do build.itemsTab.items[id] = nil end
				if not ok then error(out, 0) end
				local n = numbers(out)
				res.together = { changes = array({}), dps = n.dps, ehp = n.ehp, by_skill = skills, worse = broken(out, base) }
				for i, c in ipairs(chosen) do res.together.changes[i] = { slot = c.slot, name = c.name, kind = c.kind, unique = c.unique, remove = c.remove, text = c.text } end
			end
		end
		return res
	end

	function M.affinity(a)
		need()
		local skills, base = choose(a)
		local worn, slot = array({}), nil
		for _, it in ipairs(affinityItems()) do if it.item.type == "Jewel" then slot = slotCalled(it.slot) end end
		if not slot then
			local free = {}
			for _, s in ipairs(slots()) do
				if build.itemsTab:IsItemValidForSlot(pale({}), s.slotName) then free[#free + 1] = s.slotName; if s.slotName == a.slot then slot = s end end
			end
			if not slot then fail(#free == 0 and "This build has no jewel socket for Pale Sovereign's Demand" or "No Pale Sovereign's Demand is worn: give the jewel socket to measure it in: " .. table.concat(free, ", ")) end
		end
		local dbs, set = affinityCounts(), skillSet()
		for _, d in ipairs(describeAffinities()) do
			local w = { name = d.name, tag = d.tag, items = d.counts[set].items, counts = d.counts, next = array({}) }
			for _, l in ipairs(d.lines) do if l.needs > w.items then w.next[#w.next + 1] = { needs = l.needs, short = l.needs - w.items, text = l.text, counted = l.status ~= "not_counted" } end end
			worn[#worn + 1] = w
		end
		local res = { slot = slot.slotName, set = set, now = numbers(base), worn = worn, skills = skills, config_hints = M.describe.config_hints(true) }
		for _, w in ipairs(worn) do
			if not a.reach or w.name:lower() == a.reach:lower() then for _, n in ipairs(w.next) do local r = withItems(w.tag, n.short); n.dps, n.ehp, n.by_skill = r.dps, r.ehp, r.by_skill end end
		end
		if a.reach then
			local known = build.data.affinities[a.reach:lower()] or fail("There is no affinity named " .. a.reach)
			for _, w in ipairs(worn) do if w.name:lower() == a.reach:lower() then res.reach = reach(a, w, dbs, base) end end
			if not res.reach then fail(a.reach .. " is not on the jewel worn. Equip a jewel that grants it first") end
			return res
		end
		res.affinities, res.best, res.safe, res.empty = compare(slot, a.goal, dbs, base, a.detail, worn)
		return res
	end
	-- ---------- Time-Lost jewels: what is in each circle, which mods pay there, and where the jewels worn belong
	local SIZES, NODES = { "JewelRadiusMediumSize", "JewelRadiusLargeSize" }, { Normal = "small", Notable = "notable" }
	local KINDS = { "small", "notable" }
	local function sockets()
		local out = {}
		for _, s in ipairs(build.itemsTab.orderedSlots) do
			local n = s.nodeId and build.spec.allocNodes[s.nodeId]
			if n and n.nodesInRadius and not n.sinister then out[#out + 1] = s end
		end
		return out
	end
	local function socketNamed(name)
		for _, s in ipairs(sockets()) do if s.slotName == name then return s end end
		fail(tostring(name) .. " is not a jewel socket this build has taken")
	end
	local function timeLost(item) return item and item.base and item.base.type == "Jewel" and item.base.subType == "Radius" and item.rarity ~= "UNIQUE" and item.rarity ~= "RELIC" end
	-- The passives the main skill's weapon set has, in the circle of a socket. but: passives another jewel's circle has as well
	local function circle(node, size, but)
		local index = data.resolveTimeLostRadiusIndex(size, build.calcsTab.mainEnv.modDB:Sum("INC", nil, "NonUniqueTimeLostJewelRadius"))
		local out = { size = ({ "Small", "Medium", "Large", "Very Large" })[size], radius = math.floor(data.jewelRadius[index].outer * data.gameConstants["PassiveTreeJewelDistanceMultiplier"]), small = 0, notable = 0, attribute = 0, names = array({}), ids = {} }
		for id, n in pairs(node.nodesInRadius[index]) do
			local on = build.calcsTab.mainEnv.allocNodes[id]
			if on and not on.ascendancyName and NODES[on.type] and not (but and but[id]) then
				local k = on.type == "Normal" and on.isAttribute and "attribute" or NODES[on.type]
				out[k] = out[k] + 1
				out.ids[id] = k
				if k == "notable" then out.names[#out.names + 1] = clean(on.dn) end
			end
		end
		table.sort(out.names)
		return out
	end
	-- Radius of the Small, Medium and Large circle on the tree, as this build has them
	function M.describe.jewel_radii()
		local out, more = array({}), build.calcsTab.mainEnv and build.calcsTab.mainEnv.modDB:Sum("INC", nil, "NonUniqueTimeLostJewelRadius") or 0
		for i = 1, 3 do out[i] = math.floor(data.jewelRadius[data.resolveTimeLostRadiusIndex(i, more)].outer * data.gameConstants["PassiveTreeJewelDistanceMultiplier"]) end
		return out
	end
	local function radii(node)
		local out = array({})
		for i = 1, 3 do local c = circle(node, i); c.ids = nil; out[i] = c end
		return out
	end
	local function made(base, ids)
		local item = newItem({ base = base, title = "Target" })
		setMods(item, ids)
		return item
	end
	local function tryIn(calc, s, item) return many(trying(calc, s.slotName, item)) end
	local BASES = { "Ruby", "Emerald", "Sapphire", "Diamond" }

	-- What one passive gives with each mod, measured where most passives of its kind are. The values of the mods of a jewel add
	-- up nearly, so they choose which jewels to make; every number given out is of a whole jewel in the build
	local function valueMods(calc, open, covered)
		local all, places, out, rows = made("Time-Lost Diamond", {}), {}, {}, array({})
		for _, kind in ipairs(KINDS) do
			for _, s in ipairs(open) do
				local n = circle(build.spec.nodes[s.nodeId], 2, covered[s.slotName])[kind]
				if n > 0 and (not places[kind] or n > places[kind].n) then places[kind] = { slot = s, n = n } end
			end
			local at = places[kind]
			if at then at.base = numbers(tryIn(calc, at.slot, made("Time-Lost Diamond", { SIZES[1] }))) end
		end
		local bases = {}
		for _, b in ipairs(BASES) do bases[b] = made("Time-Lost " .. b, {}) end
		for id, mod in pairs(all.affixes) do
			local kind = KINDS[mod.nodeType or 0]
			if kind and all:GetModSpawnWeight(mod) > 0 then
				local m = { id = id, mod = mod, kind = kind, dps = 0, ehp = 0, name = id, bases = {} }
				for _, b in ipairs(BASES) do if bases[b]:GetModSpawnWeight(mod) > 0 then m.bases[b] = true end end
				local at = places[kind]
				if at then
					local got = numbers(tryIn(calc, at.slot, made("Time-Lost Diamond", { SIZES[1], id })))
					m.dps, m.ehp = (got.dps - at.base.dps) / at.n, (got.ehp - at.base.ehp) / at.n
				end
				out[#out + 1] = m
				local row = { id = id, text = modText(mod), kind = kind, affix = mod.type, bases = array({}), dps_each = num(m.dps), ehp_each = num(m.ehp) }
				for _, b in ipairs(BASES) do if m.bases[b] then row.bases[#row.bases + 1] = b end end
				rows[#rows + 1] = row
			end
		end
		return out, rows
	end

	local EFFECTS = { { id = "JewelRadiusSmallNodeEffect", kind = "small" }, { id = "JewelRadiusNotableEffectNew", kind = "notable" } }
	-- For one socket: the best jewel of each base
	local function targetsOf(calc, s, mods, covered, goal, base)
		local by, order, node = goal == "ehp" and "ehp" or "dps", better(goal), build.spec.nodes[s.nodeId]
		local empty, sizes = numbers(tryIn(calc, s, made("Time-Lost Diamond", {}))), {}
		for size = 1, 3 do
			local ids = size > 1 and { SIZES[size - 1] } or {}
			local x = { count = circle(node, size, covered), ids = ids, effect = {} }
			x.base = size > 1 and numbers(tryIn(calc, s, made("Time-Lost Diamond", ids))) or empty
			for _, e in ipairs(EFFECTS) do x.effect[e.kind] = numbers(tryIn(calc, s, made("Time-Lost Diamond", { e.id, ids[1] })))[by] - x.base[by] end
			sizes[size] = x
		end
		local out = {}
		for _, b in ipairs(BASES) do
			local plans = {}
			for size, x in ipairs(sizes) do
				local lists = { Prefix = {}, Suffix = {} }
				for _, m in ipairs(mods) do
					local worth = m[by] * x.count[m.kind] * (size == 3 and m.kind == "small" and 0.75 or 1)
					if m.bases[b] and worth > 0 then table.insert(lists[m.mod.type], { id = m.id, worth = worth, kind = m.kind, group = m.mod.group }) end
				end
				for _, l in pairs(lists) do table.sort(l, function(p, q) if p.worth ~= q.worth then return p.worth > q.worth end return p.id < q.id end); for i = #l, 6, -1 do l[i] = nil end end
				for _, e in ipairs(EFFECTS) do table.insert(lists.Suffix, { id = e.id, worth = x.effect[e.kind], effect = e.kind, group = e.id }) end
				-- Every one, two or none of a list
				local function pairsOf(list, most)
					local sets = { {} }
					for i, p in ipairs(list) do
						sets[#sets + 1] = { p }
						if most > 1 then for k = i + 1, #list do if list[k].group ~= p.group then sets[#sets + 1] = { p, list[k] } end end end
					end
					return sets
				end
				for _, pre in ipairs(pairsOf(lists.Prefix, 2 - #x.ids)) do
					for _, suf in ipairs(pairsOf(lists.Suffix, 2)) do
						local more, total, ids = { small = 1, notable = 1 }, x.base[by], {}
						for _, p in ipairs(suf) do if p.effect then more[p.effect] = 1.2 end end
						for _, id in ipairs(x.ids) do ids[#ids + 1] = id end
						for _, l in ipairs({ pre, suf }) do for _, p in ipairs(l) do total = total + p.worth * (p.effect and 1 or more[p.kind]); ids[#ids + 1] = p.id end end
						plans[#plans + 1] = { ids = ids, total = total, key = table.concat(ids, ",") }
					end
				end
			end
			table.sort(plans, function(p, q) if p.total ~= q.total then return p.total > q.total end return p.key < q.key end)
			local best
			for i = 1, math.min(4, #plans) do
				local item = made("Time-Lost " .. b, plans[i].ids)
				local stats = tryIn(calc, s, item)
				local t = numbers(stats)
				t.name, t.slot, t.base, t.text, t.worse, t.mods, t.size = plans[i].key, s.slotName, "Time-Lost " .. b, item:BuildRaw(), broken(stats, base), array({}), "Small"
				for _, id in ipairs(plans[i].ids) do
					if id == SIZES[1] then t.size = "Medium" elseif id == SIZES[2] then t.size = "Large" end
					t.mods[#t.mods + 1] = modText(item.affixes[id])
				end
				if not best or order(t, best) then best = t; best.item = item end
			end
			best.by_skill, best.rage_lost, best.item = bySkill(trying(calc, s.slotName, best.item)), M.describe.rage_lost(s.slotName, best.item), nil
			out[#out + 1] = best
		end
		table.sort(out, order)
		for _, t in ipairs(out) do t.name = nil end
		return out, empty
	end

	-- f may put jewels in sockets with the function it is given; they go back, and the build is as it was afterwards.
	-- The numbers in between come from a calculator of their own: drawing the whole build again each time is slow
	local function placing(f)
		local was, state = {}, snapshot()
		for _, s in ipairs(sockets()) do was[#was + 1] = { s, s.selItemId or 0 } end
		local function put(list) for _, p in ipairs(list) do if (p[1].selItemId or 0) ~= p[2] then p[1]:SetSelItemId(p[2]) end end end
		local ok, res = pcall(f, put, function() put(was) end)
		put(was)
		recalc()
		if snapshot().xml ~= state.xml then open(state) end
		if not ok then error(res, 0) end
		return res
	end

	-- The Time-Lost jewels worn in other sockets; jewels in their way go where they came from
	local function arrange(open, goal, base)
		local tab, mine, rest, order = build.itemsTab, {}, {}, better(goal)
		for i, s in ipairs(open) do
			local item = tab.items[s.selItemId or 0]
			if timeLost(item) then mine[#mine + 1] = { at = i, id = s.selItemId, item = item } else rest[#rest + 1] = { at = i, id = s.selItemId or 0, item = item } end
		end
		if #mine == 0 or #open < 2 then return end
		-- Each jewel alone in each socket, the other Time-Lost jewels off
		local off, worth = {}, {}
		for _, m in ipairs(mine) do off[#off + 1] = { open[m.at], 0 } end
		return placing(function(place, back)
			place(off)
			local calc = build.calcsTab.calcs.getMiscCalculator(build)
			for k, m in ipairs(mine) do
				worth[k] = {}
				for i, s in ipairs(open) do worth[k][i] = tab:IsItemValidForSlot(m.item, s.slotName) and numbers(tryIn(calc, s, m.item))[goal == "ehp" and "ehp" or "dps"] or -math.huge end
			end
			local ways, taken, at = {}, {}, {}
			local function go(k, total)
				if k > #mine then
					local w = { total = total, name = table.concat(at, ","), at = {} }
					for i, v in ipairs(at) do w.at[i] = v end
					ways[#ways + 1] = w
					return
				end
				for i = 1, #open do if not taken[i] and worth[k][i] > -math.huge then taken[i] = true; at[k] = i; go(k + 1, total + worth[k][i]); taken[i] = nil; at[k] = nil end end
			end
			go(1, 0)
			table.sort(ways, function(x, y) if x.total ~= y.total then return x.total > y.total end return x.name < y.name end)
			local best = numbers(base); best.name, best.worse = "", {}
			local worn = best
			for i = 1, math.min(12, #ways) do
				local put, moves, full = {}, array({}), {}
				for k, m in ipairs(mine) do put[#put + 1] = { open[ways[i].at[k]], m.id, m.at }; full[ways[i].at[k]] = true end
				-- The others stay where they are if they can
				local free, homeless = {}, {}
				for _, x in ipairs(rest) do if full[x.at] then homeless[#homeless + 1] = x else full[x.at] = true end end
				for k = 1, #open do if not full[k] then free[#free + 1] = k end end
				for k, x in ipairs(homeless) do put[#put + 1] = { open[free[k]], x.id, x.at } end
				for _, p in ipairs(put) do if p[2] ~= 0 and open[p[3]] ~= p[1] then moves[#moves + 1] = { slot = p[1].slotName, from = open[p[3]].slotName, name = clean(tab.items[p[2]].title or tab.items[p[2]].name) } end end
				if #moves > 0 then
					back()
					local fine, stats = pcall(function() place(put); return many(drawn) end)
					if fine then
						local t = numbers(stats)
						t.name, t.moves, t.worse = ways[i].name, moves, broken(stats, base)
						local gain = t[goal == "ehp" and "ehp" or "dps"] - best[goal == "ehp" and "ehp" or "dps"]
						if gain > 0.5 and #t.worse == 0 then best = t; best.put = put end
					end
				end
			end
			if best ~= worn then back(); place(best.put); best.by_skill = bySkill(drawn); best.name, best.put = nil, nil; return best end
		end)
	end

	-- A jewel copied from a shop: its numbers in every socket, and what each of its lines adds in the best one
	local function rate(calc, item, open, found, goal, base)
		local by, rows, order = goal == "ehp" and "ehp" or "dps", array({}), better(goal)
		for _, s in ipairs(open) do
			local stats, on = tryIn(calc, s, item), build.itemsTab.items[s.selItemId or 0]
			local t = numbers(stats)
			t.by_skill, t.rage_lost = bySkill(trying(calc, s.slotName, item)), M.describe.rage_lost(s.slotName, item)
			t.slot, t.name, t.replaces, t.worse = s.slotName, s.slotName, on and clean(on.title or on.name) or nil, broken(stats, base)
			local top = found[s.slotName]
			local room = top.best[by] - top.empty[by]
			t.of_best = room > 0 and num(math.max(0, (t[by] - top.empty[by]) / room * 100)) or nil
			rows[#rows + 1] = t
		end
		table.sort(rows, order)
		for _, t in ipairs(rows) do t.name = nil end
		local lines, s = array({}), slotCalled(rows[1].slot)
		for i, l in ipairs(item.explicitModLines) do
			if not l.line:lower():find("^upgrades radius") then
				local it = copyOf(item)
				table.remove(it.explicitModLines, i)
				it:BuildAndParseRaw()
				local t = numbers(tryIn(calc, s, it))
				lines[#lines + 1] = { text = clean(itemLib.applyRange(l.line, l.range or 0.5, l.valueScalar)), dps_gain = num(rows[1].dps - t.dps), ehp_gain = num(rows[1].ehp - t.ehp) }
			end
		end
		return { name = clean(item.title or item.name), base = item.baseName, slots = rows, lines = lines }
	end

	function M.time_lost(a)
		need()
		local skills, base = choose(a)
		local tab, spec, item = build.itemsTab, build.spec, nil
		if a.text then
			item = readItem({ text = a.text })
			if not timeLost(item) then fail("This is not a Time-Lost jewel (Time-Lost Ruby, Emerald, Sapphire or Diamond)") end
		end
		local res, open, calc = { now = numbers(base), set = skillSet(), sockets = array({}), targets = array({}), nearby = array({}), skills = skills, config_hints = M.describe.config_hints(true) }, sockets(), build.calcsTab:GetMiscCalculator()
		-- PoB gives a passive in two circles the lines of one jewel only
		local circles, covered = {}, {}
		for _, s in ipairs(open) do local it = tab.items[s.selItemId or 0]; if timeLost(it) then circles[s.slotName] = circle(spec.nodes[s.nodeId], it.jewelRadiusIndex or 1).ids end end
		for _, s in ipairs(open) do
			covered[s.slotName] = {}
			for other, ids in pairs(circles) do if other ~= s.slotName then for id in pairs(ids) do covered[s.slotName][id] = true end end end
			local n, it, twice = spec.nodes[s.nodeId], tab.items[s.selItemId or 0], 0
			for id in pairs(circles[s.slotName] or {}) do if covered[s.slotName][id] then twice = twice + 1 end end
			res.sockets[#res.sockets + 1] = { slot = s.slotName, node = s.nodeId, x = math.floor(n.x), y = math.floor(n.y), name = it and clean(it.title or it.name) or nil, base = it and it.baseName or nil, time_lost = timeLost(it) or false, size = timeLost(it) and ({ "Small", "Medium", "Large", "Very Large" })[it.jewelRadiusIndex or 1] or nil, shared = twice, radii = radii(n) }
		end
		for id, n in pairs(spec.nodes) do
			if n.type == "Socket" and not spec.allocNodes[id] and n.nodesInRadius and not n.sinister and not n.ascendancyName and (n.pathDist or 1000) <= 8 then
				res.nearby[#res.nearby + 1] = { node = id, x = math.floor(n.x), y = math.floor(n.y), points = n.pathDist, radii = radii(n) }
			end
		end
		table.sort(res.nearby, function(x, y) if x.points ~= y.points then return x.points < y.points end return x.node < y.node end)
		for i = #res.nearby, 7, -1 do res.nearby[i] = nil end
		if #open == 0 then if item then fail("This build has no jewel socket on the tree") end res.mods = array({}); return res end
		local mods, rows = valueMods(calc, open, covered)
		local found, by = {}, a.goal == "ehp" and "ehp_each" or "dps_each"
		for i, s in ipairs(open) do
			local list, empty = targetsOf(calc, s, mods, covered[s.slotName], a.goal, base)
			res.sockets[i].empty, found[s.slotName] = empty, { best = list[1], empty = empty }
			for _, t in ipairs(list) do res.targets[#res.targets + 1] = t end
		end
		local second = by == "dps_each" and "ehp_each" or "dps_each"
		table.sort(rows, function(x, y)
			if x[by] ~= y[by] then return x[by] > y[by] end
			if x[second] ~= y[second] then return x[second] > y[second] end
			return x.id < y.id
		end)
		for i = #rows, 1, -1 do if i > 30 or rows[i].dps_each <= 0 and rows[i].ehp_each <= 0 then table.remove(rows, i) end end
		res.mods = rows
		if item then res.rated = rate(calc, item, open, found, a.goal, base) end
		res.arrange = arrange(open, a.goal, base)
		return res
	end
	-- Jewels to other sockets, all at once: each into 'slot' from the socket it is in now
	function M.move_jewels(a)
		need()
		local put, to, from, had = {}, {}, {}, describeAffinities()
		for _, m in ipairs(a.moves or {}) do
			local s, f = socketNamed(m.slot), socketNamed(m.from)
			if to[m.slot] or from[m.from] then fail("A socket is named twice") end
			to[m.slot], from[m.from] = true, f.selItemId or 0
			put[#put + 1] = { s, f.selItemId or 0 }
		end
		if #put == 0 then fail("Give the moves") end
		for n in pairs(from) do
			-- What leaves a socket nothing goes into leaves it empty; what stays may not be lost under a jewel put on it
			if not to[n] then put[#put + 1] = { socketNamed(n), 0 } end
		end
		for _, m in ipairs(a.moves) do if from[m.slot] == nil and (socketNamed(m.slot).selItemId or 0) ~= 0 then fail("The jewel in " .. m.slot .. " would be lost: name the two sockets both ways to exchange them") end end
		local state = change(function() for _, p in ipairs(put) do p[1]:SetSelItemId(p[2]) end; build.itemsTab:PopulateSlots() end)
		state.affinity_lost = affinityLost(had, state.affinities)
		return state
	end

	-- ---------- Timeless jewels: what one may do in each socket, and what one does once its notables were seen in game
	-- How often each notable comes up: the published spawn weights (poe2db). Undying Hate has all alike, but for one that never comes
	local WEIGHTS = { kalguur = { 1000, 1000, 250, 1000, 500, 500, 500, 500, 500, 500, 500, 500, 250, 1000, 1000, 500, 500, 500, 500, 500, 500, 500, 500, 500, 500, 500, 1000, 500, 500, 500, 500, 500, 250, 500, 1000, 500, 500 }, abyss = { [22] = 0 } }
	local JEWELS = {
		{ name = "Undying Hate", kind = "abyss", leaders = { "Amanamu", "Kulemak", "Kurgal", "Tecrod", "Ulaman" }, line = "Glorifying the defilement of 79 souls in tribute to %s", by = "Abyssals" },
		{ name = "Heroic Tragedy", kind = "kalguur", leaders = { "Vorana", "Medved", "Olroth" }, line = "Remembrancing 100 songworthy deeds by the line of %s", by = "Kalguur" },
	}
	local function jewelOf(item) local c = conqueror(item); for _, j in ipairs(JEWELS) do if c and j.kind == c.conqueror.type then return j, c end end end
	local function legion(kind)
		local out, all = {}, 0
		for _, n in ipairs(build.spec.tree.legion.nodes) do
			local i = n.id:match("^" .. kind .. "_notable_?(%d+)$")
			local weight = i and (WEIGHTS[kind][tonumber(i)] or 100) or 0
			if weight > 0 then out[#out + 1] = { id = n.id, name = n.dn, stats = clean(table.concat(n.sd or {}, "; ")), weight = weight, node = n }; all = all + weight end
		end
		for _, n in ipairs(out) do n.part = n.weight / all end
		return out
	end
	-- The notables taken that the jewel in a socket conquers. counts: the main skill's weapon set has it
	local function conquered(socket)
		local spec, set, out, stones, small = build.spec, skillSet(), array({}), array({}), 0
		local s = spec.nodes[socket]
		local item = build.itemsTab.items[spec.jewels[socket] or 0]
		local seen = seenIn(spec, socket) or {}
		for id in pairs(item and s.nodesInRadius[item.jewelRadiusIndex or 4] or {}) do
			local n = spec.allocNodes[id]
			if n and n.conqueredBy and not n.ascendancyName then
				if n.type == "Notable" then
					local became = seen[id]
					out[#out + 1] = { id = id, name = clean(spec.tree.nodes[id].dn), counts = (n.allocMode or 0) == 0 or n.allocMode == set, becomes = became and clean(n.dn) or nil, stats = became and clean(table.concat(n.sd or {}, "; ")) or nil }
				elseif n.type == "Keystone" then stones[#stones + 1] = { id = id, name = clean(spec.tree.nodes[id].dn), becomes = clean(n.dn), stats = clean(table.concat(n.sd or {}, "; ")) }
				elseif n.type == "Normal" then small = small + 1 end
			end
		end
		local function byName(x, y) if x.name ~= y.name then return x.name < y.name end return x.id < y.id end
		table.sort(out, byName); table.sort(stones, byName)
		return out, stones, small
	end
	local function describe(s)
		local j, c = jewelOf(build.itemsTab.items[s.selItemId or 0])
		local r = { slot = s.slotName, jewel = j.name, leader = j.leaders[c.conqueror.id], number = c.id, unknown = 0 }
		r.notables, r.keystones, r.small = conquered(s.nodeId)
		for _, n in ipairs(r.notables) do if not n.becomes then r.unknown = r.unknown + 1 end end
		return r
	end
	function M.describe.timeless()
		local out = array({})
		for _, s in ipairs(sockets()) do if jewelOf(build.itemsTab.items[s.selItemId or 0]) then out[#out + 1] = describe(s) end end
		return out
	end
	-- Only one Historic jewel can be worn: another one goes. The passives are conquered when the tree is worked out, not by PoB's calculator
	local function settle(s, id)
		for _, o in ipairs(sockets()) do if o ~= s and jewelOf(build.itemsTab.items[o.selItemId or 0]) then o:SetSelItemId(0) end end
		if (s.selItemId or 0) ~= id then s:SetSelItemId(id) end
		build.spec:BuildAllDependsAndPaths()
	end
	local lastId = 910000
	-- Runs f with a function that puts a jewel in a socket for now
	local function lending(f)
		local ids, spec = {}, build.spec
		local seen = spec.studioSeen
		local ok, res = pcall(placing, function(_, back)
			return f(function(s, item)
				back()
				lastId = lastId + 1
				item.id = lastId
				ids[#ids + 1], build.itemsTab.items[item.id] = item.id, item
				settle(s, item.id)
			end)
		end)
		spec.studioSeen = seen
		for _, id in ipairs(ids) do build.itemsTab.items[id] = nil end
		build.spec:BuildAllDependsAndPaths()
		recalc()
		if not ok then error(res, 0) end
		return res
	end
	local function timeless(j, leader)
		return (readItem({ text = "Rarity: UNIQUE\n" .. j.name .. "\nTimeless Jewel\nLimited to: 1 Historic\nRadius: Very Large\nImplicits: 0\n" .. j.line:format(leader) .. "\nPassives in radius are Conquered by the " .. j.by .. "\nHistoric" }))
	end

	function M.timeless(a)
		need()
		local skills, base = choose(a)
		local by, order, now = a.goal == "ehp" and "ehp" or "dps", better(a.goal), numbers(base)
		local res = { now = now, skills = skills, number_known = false, sockets = array({}), pools = {}, config_hints = M.describe.config_hints(true) }
		local pools = {}
		for _, j in ipairs(JEWELS) do
			pools[j.kind], res.pools[j.kind] = legion(j.kind), array({})
			for i, n in ipairs(pools[j.kind]) do res.pools[j.kind][i] = { id = n.id, name = n.name, stats = n.stats, chance = num(n.part * 100) } end
		end
		lending(function(lend)
			for _, s in ipairs(sockets()) do
				local on = build.itemsTab.items[s.selItemId or 0]
				local replaces, rage = on and clean(on.title or on.name) or nil, M.describe.rage_lost(s.slotName, timeless(JEWELS[1], JEWELS[1].leaders[1]))
				for _, j in ipairs(JEWELS) do
					local row = { slot = s.slotName, node = s.nodeId, jewel = j.name, kind = j.kind, replaces = replaces, best = array({}), rage_lost = rage }
					local calc, off
					-- The jewel with none of the notables: what it takes away, and its keystone
					local function without(leader)
						lend(s, timeless(j, leader))
						off = {}
						row.notables, row.keystones, row.small = conquered(s.nodeId)
						for _, n in ipairs(row.notables) do n.becomes, n.stats = nil, nil; if n.counts then off[build.spec.nodes[n.id]] = true end end
						calc = build.calcsTab.calcs.getMiscCalculator(build)
						return many(function(skip) return calc({ removeNodes = off }, nil, nil, skip) end)
					end
					local first = without(j.leaders[1])
					if #row.keystones > 0 then
						row.leaders = array({})
						for i, leader in ipairs(j.leaders) do
							local stats = i == 1 and first or without(leader)
							local r = numbers(stats)
							r.name, r.keystone, r.worse = leader, row.keystones[1].becomes, broken(stats, base)
							row.leaders[i] = r
						end
						table.sort(row.leaders, order)
						row.leader = row.leaders[1].name
						first = without(row.leader)
					end
					local stats = first
					row.without, row.worse = numbers(stats), broken(stats, base)
					local count = 0
					for _ in pairs(off) do count = count + 1 end
					row.counts = count
					if count > 0 then
						local list = {}
						for i, n in ipairs(pools[j.kind]) do
							local got = numbers(many(function(skip) return calc({ removeNodes = off, addNodes = { [n.node] = true } }, nil, nil, skip) end))
							list[i] = { name = n.name, id = n.id, stats = n.stats, part = n.part, dps = got.dps / math.max(row.without.dps, 1e-6), ehp = got.ehp / math.max(row.without.ehp, 1e-6) }
						end
						-- Many jewels drawn by chance. The gains of notables are taken to multiply
						local seed, draws, wins = 20260101, {}, 0
						local function random() seed = (seed * 16807) % 2147483647; return seed / 2147483647 end
						for i = 1, 4000 do
							local d = { dps = row.without.dps, ehp = row.without.ehp, name = tostring(i) }
							for _ = 1, count do
								local r, k = random(), 1
								while k < #list and r > list[k].part do r = r - list[k].part; k = k + 1 end
								d.dps, d.ehp = d.dps * list[k].dps, d.ehp * list[k].ehp
							end
							if d[by] > now[by] * 1.0001 then wins = wins + 1 end
							draws[i] = d
						end
						table.sort(draws, function(x, y) return order(y, x) end)
						row.chance = num(wins / #draws * 100)
						for k, at in pairs({ low = 0.1, middle = 0.5, high = 0.9 }) do local d = draws[math.floor(#draws * at)]; row[k] = { dps = num(d.dps), ehp = num(d.ehp) } end
						table.sort(list, order)
						for i, n in ipairs(list) do
							if i <= 8 and n[by] > 1.00001 then row.best[#row.best + 1] = { id = n.id, name = n.name, stats = n.stats, chance = num(n.part * 100), dps_gain = num((n.dps - 1) * 100), ehp_gain = num((n.ehp - 1) * 100) } end
						end
					end
					res.sockets[#res.sockets + 1] = row
				end
			end
		end)
		table.sort(res.sockets, function(x, y)
			if (x.chance or -1) ~= (y.chance or -1) then return (x.chance or -1) > (y.chance or -1) end
			if x.without[by] ~= y.without[by] then return x.without[by] > y.without[by] end
			if x.slot ~= y.slot then return x.slot < y.slot end
			return x.jewel < y.jewel
		end)
		return res
	end

	-- The jewel of the text, or the one worn, with what was seen; checks the names
	local function named(a, item)
		local s = socketNamed(a.slot)
		local j, c = jewelOf(item or build.itemsTab.items[s.selItemId or 0])
		if not j then fail(item and "This is not Undying Hate or Heroic Tragedy" or a.slot .. " holds no Undying Hate or Heroic Tragedy: give its text") end
		return s, j, c
	end
	local function note(s, j, c, seen)
		local spec, nodes, known = build.spec, {}, {}
		for id, became in pairs(seenIn(spec, s.nodeId) or {}) do nodes[id] = became end
		for _, n in ipairs(spec.tree.legion.nodes) do if n.id:find("^" .. j.kind .. "_notable") then known[n.id], known[n.dn:lower()] = n.id, n.id end end
		for _, x in ipairs(seen or {}) do
			local n = spec.nodes[tonumber(x.node) or -1]
			if not n or n.type ~= "Notable" or not n.conqueredBy then fail("Passive " .. tostring(x.node) .. " is not a notable in the circle of " .. s.slotName) end
			nodes[n.id] = x.notable ~= "" and (known[tostring(x.notable):lower()] or fail(tostring(x.notable) .. " is not a notable of " .. j.name)) or nil
		end
		local all = {}
		for k, v in pairs(spec.studioSeen or {}) do all[k] = v end
		all[s.nodeId] = { jewel = seenKey(c), nodes = nodes }
		spec.studioSeen = all
		spec:BuildAllDependsAndPaths()
	end
	function M.try_timeless(a)
		need()
		local item = a.text and readItem({ text = a.text })
		local s, j, c = named(a, item)
		local skills = choose({})
		local before, rage = pick(build.calcsTab.mainOutput), M.describe.rage_lost(s.slotName, item or build.itemsTab.items[s.selItemId])
		return lending(function(lend)
			if item then lend(s, item) end
			note(s, j, c, a.seen)
			local r = describe(s)
			r.before, r.after, r.skills, r.by_skill, r.rage_lost = before, pick(drawn()), skills, bySkill(drawn), rage
			r.worse, r.pool = broken(r.after, before), array({})
			for i, n in ipairs(legion(j.kind)) do r.pool[i] = n.name end
			table.sort(r.pool)
			return r
		end)
	end
	function M.equip_timeless(a)
		need()
		local had, item = describeAffinities(), a.text and readItem({ text = a.text })
		local s, j, c = named(a, item)
		local state = change(function()
			if item then
				build.itemsTab:AddItem(item, true)
				settle(s, item.id)
				build.itemsTab:PopulateSlots()
			end
			note(s, j, c, a.seen)
		end)
		state.equipped, state.affinity_lost = s.slotName, affinityLost(had, state.affinities)
		return state
	end

	-- ---------- Grand Spectrum: every mix of one to three together, since each counts all of them
	local KINDS3, MOST = { "Ruby", "Emerald", "Sapphire" }, 3
	local function spectrum(base)
		for key, u in pairs(uniqueList()) do if u.title == "Grand Spectrum" and u.baseName == base then return (readItem({ unique = key })) end end
		fail("A Grand Spectrum is a Ruby, Emerald or Sapphire")
	end
	local function isSpectrum(item) return item and item.title == "Grand Spectrum" end
	function M.spectrum(a)
		need()
		local tab, had = build.itemsTab, describeAffinities()
		local skills, base = choose(a)
		local order, res = soundFirst(better(a.goal)), { now = numbers(base), skills = skills, worn = 0, sets = array({}), config_hints = M.describe.config_hints(true) }
		local open, was, items, worth = {}, {}, {}, {}
		for _, k in ipairs(KINDS3) do
			local line = itemLines(spectrum(k))[1]
			items[k], worth[k] = {}, { text = clean(line), value = tonumber(clean(line):match("%d+")) }
		end
		for _, s in ipairs(sockets()) do
			local item = tab.items[s.selItemId or 0]
			if isSpectrum(item) then res.worn = res.worn + 1 end
			if tab:IsItemValidForSlot(spectrum("Ruby"), s.slotName) then open[#open + 1] = s end
			was[s.slotName] = item and not isSpectrum(item) and { name = clean(item.title or item.name), rage = M.describe.rage_lost(s.slotName, spectrum("Ruby")) } or nil
		end
		if #open == 0 then fail("This build has no jewel socket on the tree") end
		res.now.life, res.now.spirit = base.Life, base.Spirit
		local ids = {}
		local ok, err = pcall(placing, function(place)
			-- Three jewels whose kind changes in place: moving one makes PoB work the whole tree out again
			for i = 1, MOST do lastId = lastId + 1; ids[i] = lastId; tab.items[lastId] = spectrum("Ruby") end
			for _, k in ipairs(KINDS3) do for i = 1, MOST do local item = spectrum(k); item.id = ids[i]; items[k][i] = item end end
			for i = 1, MOST do tab.items[ids[i]] = items.Ruby[i] end
			local plain = {}
			for _, s in ipairs(sockets()) do plain[s] = isSpectrum(tab.items[s.selItemId or 0]) and 0 or s.selItemId or 0 end
			local function lay(at, ids)
				local put = {}
				for s, id in pairs(plain) do put[#put + 1] = { s, id } end
				for i, s in ipairs(at) do for _, p in ipairs(put) do if p[1] == s then p[2] = ids and ids[i] or 0 end end end
				place(put)
			end
			local function paint(list) for i, k in ipairs(list) do tab.items[ids[i]] = items[k][i] end end
			-- With many sockets, those whose jewel is missed least
			if #open > 6 then
				local cost = {}
				for _, s in ipairs(open) do lay({ s }); cost[s] = numbers(many(drawn)); cost[s].name, cost[s].worse = s.slotName, {} end
				table.sort(open, function(x, y) return order(cost[x], cost[y]) end)
				for i = #open, 7, -1 do open[i] = nil end
			end
			local lists, at, best = {}, {}, {}
			local function mixes(from, list)
				if #list > 0 then lists[#lists + 1] = { unpack(list) } end
				if #list < math.min(MOST, #open) then for k = from, #KINDS3 do list[#list + 1] = KINDS3[k]; mixes(k, list); list[#list] = nil end end
			end
			mixes(1, {})
			-- Every choice of sockets, and in it every mix of that many: which jewel is in which of them changes nothing
			local function go(from)
				if #at > 0 then
					lay(at, ids)
					for _, list in ipairs(lists) do
						if #list == #at then
							paint(list)
							local stats = many(drawn)
							local t = numbers(stats)
							t.name, t.worse, t.life, t.spirit, t.spirit_left, t.fire, t.cold, t.lightning, t.jewels, t.at = "", broken(stats, base), stats.Life, stats.Spirit, stats.SpiritUnreserved, stats.FireResist, stats.ColdResist, stats.LightningResist, array({}), { unpack(at) }
							for i, s in ipairs(at) do t.jewels[i] = { slot = s.slotName, base = list[i] }; t.name = t.name .. s.slotName end
							if not best[list] or order(t, best[list]) then best[list] = t end
						end
					end
				end
				if #at < MOST then for i = from, #open do at[#at + 1] = open[i]; go(i + 1); at[#at] = nil end end
			end
			go(1)
			table.sort(lists, function(x, y) if best[x].name ~= best[y].name then return best[x].name < best[y].name end return table.concat(x) < table.concat(y) end)
			local laid, lost
			for _, list in ipairs(lists) do
				local best = best[list]
				paint(list)
				if laid ~= best.name then laid = best.name; lay(best.at, ids); lost = array({}); if #had > 0 then recalc(); lost = affinityLost(had, describeAffinities()) end end
				best.by_skill, best.gives, best.replaces = bySkill(drawn), array({}), array({})
				local count, gone = {}, {}
				for _, k in ipairs(list) do count[k] = (count[k] or 0) + 1 end
				for _, k in ipairs(KINDS3) do if count[k] then best.gives[#best.gives + 1] = { base = k, jewels = count[k], text = worth[k].text, total = worth[k].value * count[k] * #list } end end
				for _, j in ipairs(best.jewels) do if was[j.slot] then best.replaces[#best.replaces + 1] = was[j.slot].name; gone[was[j.slot].name] = true end end
				for _, j in ipairs(best.jewels) do
					local rage = was[j.slot] and was[j.slot].rage
					if rage then
						best.rage_lost = best.rage_lost or array({})
						local others = array({})
						for _, n in ipairs(rage.others) do if not gone[n] then others[#others + 1] = n end end
						best.rage_lost[#best.rage_lost + 1] = { item = rage.item, lines = rage.lines, others = others }
					end
				end
				best.affinity_lost, best.at, best.name = lost, nil, table.concat(list, "+")
				res.sets[#res.sets + 1] = best
			end
		end)
		for _, id in ipairs(ids) do tab.items[id] = nil end
		recalc()
		if not ok then error(err, 0) end
		table.sort(res.sets, order)
		return res
	end
	-- The mix given and no other Grand Spectrum, as one undo step
	function M.equip_spectrum(a)
		need()
		local had, taken, put = describeAffinities(), {}, {}
		if #(a.jewels or {}) == 0 or #a.jewels > MOST then fail("Give one to three jewels") end
		for i, j in ipairs(a.jewels) do
			local s = socketNamed(j.slot)
			if taken[j.slot] then fail(j.slot .. " is named twice") end
			taken[j.slot], put[i] = true, { s, spectrum(j.base) }
		end
		local state = change(function()
			for _, s in ipairs(sockets()) do if isSpectrum(build.itemsTab.items[s.selItemId or 0]) then s:SetSelItemId(0) end end
			for _, p in ipairs(put) do build.itemsTab:AddItem(p[2], true); p[1]:SetSelItemId(p[2].id) end
			build.itemsTab:PopulateSlots()
		end)
		state.affinity_lost = affinityLost(had, state.affinities)
		return state
	end
end

function M.version() return { pob = launch.versionNumber } end

function Studio_call(fn, args)
	local ok, res = xpcall(function()
		if not M[fn] then fail("Unknown function " .. tostring(fn)) end
		local r = squire.call(fn, json.decode(args) or {})
		-- Whatever compares two builds says which pool would run dry
		local after = type(r) == "table" and type(r.before) == "table" and (type(r.after) == "table" and r.after or type(r.stats) == "table" and r.stats)
		if after then r.runs_out = M.describe.runs_out(after, r.before) end
		return r
	end, function(e)
		return type(e) == "string" and e:match("^[%w_/\\. ]+%.lua:%d+") and debug.traceback(e) or tostring(e)
	end)
	return json.encode(ok and { ok = true, result = res } or { ok = false, error = tostring(res) })
end
