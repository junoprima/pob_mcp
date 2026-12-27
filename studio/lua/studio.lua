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
local function recalc() build.buildFlag = true; runCallback("OnFrame") end
local function need() if not name then fail("No build is open. Load or create one first.") end end
local function pick(out)
	local t = {}
	for _, k in ipairs(STATS) do t[k] = num(out[k]) or (type(out.MainHand) == "table" and num(out.MainHand[k])) or nil end
	t.HitRate = num(out.HitSpeed) or t.Speed
	return t
end
local function snapshot() return { xml = build:SaveDB("studio"), name = name } end
local function open(s)
	loadBuildFromXML(s.xml, s.name)
	if not build.spec or launch.promptMsg then launch.promptMsg = nil; fail("PoB could not load this build") end
	name = s.name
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
	for id, n in pairs(build.spec.allocNodes) do if n.type ~= "ClassStart" and n.type ~= "AscendClassStart" then t[id] = true end end
	return t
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
	if not xml and a.code then
		local raw = common.base64.decode((a.code:gsub("%s", ""):gsub("-", "+"):gsub("_", "/")))
		xml = raw and Inflate(raw)
	end
	if not xml or not xml:find("<PathOfBuilding2", 1, true) or not xml:find("<Build[%s>/]") then fail("This is not a Path of Building code for PoE2") end
	return xml
end
function M.load(a)
	local xml = readCode(a)
	return replace(function() open({ xml = xml, name = a.name or "Imported build" }) end)
end

function M.state()
	if not name then return { open = false } end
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
		tree = spec.treeVersion, latest_tree = latestTreeVersion, pob = launch.versionNumber, stats = pick(build.calcsTab.mainOutput), nodes = nodes, weapon_sets = sets, attributes = texts, attribute_choice = choice,
		points = points(), config = M.describe.config(), skills = skills, main_skill = build.mainSocketGroup, undo = #undo,
		groups = M.describe.groups(), items = M.describe.items(), charms = M.describe.charms(), weapons = M.describe.weapons(), item_sets = M.describe.sets(),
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
			nodes[#nodes + 1] = { id = id, x = math.floor(n.x), y = math.floor(n.y), name = n.dn, type = n.type, asc = n.ascendancyName, stats = text,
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
	for id, n in pairs(build.spec.nodes) do
		local text = clean(table.concat(n.sd or {}, "; "))
		if n.dn and not n.isQuestReward and (n.dn:lower():find(q, 1, true) or text:lower():find(q, 1, true)) then
			out[#out + 1] = { id = id, name = n.dn, type = n.type, stats = text, taken = n.alloc or false, points = not n.alloc and n.pathDist and n.pathDist < 1000 and n.pathDist or nil, ascendancy = n.ascendancyName }
		end
	end
	table.sort(out, function(x, y)
		if (x.points or 9999) ~= (y.points or 9999) then return (x.points or 9999) < (y.points or 9999) end
		return x.id < y.id
	end)
	local total = #out
	for i = total, 31, -1 do out[i] = nil end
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
		return { before = before, after = pick(build.calcsTab.mainOutput), added = diff(now, had), removed = diff(had, now), unequipped = takenOff(was), config = M.describe.config() }
	end)
end
function M.change(a)
	need()
	if #(a.add or {}) + #(a.remove or {}) == 0 then fail("Give the passives to add or remove") end
	local had, before, was = allocated(), pick(build.calcsTab.mainOutput), worn()
	local s = change(function() edit(a) end)
	local now = allocated()
	s.before, s.added, s.removed, s.unequipped = before, diff(now, had), diff(had, now), takenOff(was)
	if #s.added + #s.removed == 0 then table.remove(undo); s.undo = #undo end
	return s
end
-- What to look at, not an edit of the build: there is nothing to undo
function M.main_skill(a)
	need()
	if not build.skillsTab.socketGroupList[a.group] then fail("There is no skill group " .. tostring(a.group)) end
	build.mainSocketGroup = a.group
	recalc()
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
	local calcs, rounds, seed, worth = 0, 0, 20251206, {}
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
					if way and #way > 0 and #way <= math.min(left, reach) then cands[#cands + 1] = { n = n, w = w, way = way, up = (worth[n.id] and random() > noise * 0.04) and worth[n.id] / #way * w or math.huge } end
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
	-- The numbers shown are those of the finished tree, computed the way the build will be
	local final
	for _, f in ipairs(found) do
		final = #f[1] + #f[2] > 0 and M.try({ add = f[1], remove = f[2], attribute = a.attribute, weapon_set = set }) or nil
		if final and score(final.after) > start + 1e-6 and #broken(final.after, base) == 0 then break end
		final = nil
	end
	if not final then
		res.add, res.remove, res.after, res.steps, res.worse, res.note = array({}), array({}), base, array({}), array({}), "Nothing better was found that keeps EHP, Life + ES, resistances, Spirit and attributes"
		res.points_left = points
		return res
	end
	res.add, res.remove, res.after, res.worse = final.added, final.removed, final.after, broken(final.after, base)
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
			res.steps[#res.steps + 1] = { id = best.n.id, name = best.n.dn, points = #best.path, stats = clean(table.concat(best.n.sd or {}, "; ")) }
		end
	end
	return res
end

-- ---------- gems
local MAX_SUPPORTS = 5
local function group(i) return build.skillsTab.socketGroupList[tonumber(i) or -1] or fail("There is no skill group " .. tostring(i)) end
local function gemName(g) return g.gemData and g.gemData.name or g.nameSpec or "" end
local function effect(g) return g.gemData and g.gemData.grantedEffect or g.grantedEffect end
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
local function describeGroups()
	local out = array({})
	for i, g in ipairs(build.skillsTab.socketGroupList) do
		local gems = array({})
		for k, gem in ipairs(g.gemList) do
			local ge = effect(gem) or {}
			gems[k] = { name = gemName(gem), level = gem.level, quality = gem.quality, enabled = gem.enabled ~= false, support = ge.support or false, lineage = ge.isLineage or nil, color = ge.color, text = type(ge.description) == "string" and clean(ge.description) or nil }
		end
		out[i] = { label = clean(g.displayLabel or g.label), enabled = g.enabled ~= false, source = g.source and true or nil, gems = gems, sets = array({}) }
		for set = 1, setCount() do if g["set" .. set] ~= false then table.insert(out[i].sets, set) end end
	end
	return out
end

function M.gem_names()
	need()
	local out, seen = array({}), {}
	for _, gd in pairs(build.data.gems) do
		local ge = gd.grantedEffect
		if ge and not ge.support and not ge.fromItem and not ge.fromTree and not ge.hideFromSideBar and not seen[gd.name] then seen[gd.name] = true; out[#out + 1] = gd.name end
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
		if g.source and (a.add or a.remove) then fail("An item grants this skill: its group cannot be changed") end
		if a.weapon_set then
			if a.weapon_set < 0 or a.weapon_set > 3 then fail("weapon_set is 1, 2 or 3, or 0 for every set") end
			for set = 1, 3 do g["set" .. set] = a.weapon_set == 0 or a.weapon_set == set end
			build.skillsTab:ProcessSocketGroup(g)
			recalc()
			-- PoB takes a set away again when its weapons cannot use the skill
			if a.weapon_set > 0 and g["set" .. a.weapon_set] == false or build.skillsTab:GetSocketGroupWeaponSet(g) ~= a.weapon_set and a.weapon_set > 0 then fail("This skill cannot be used with the weapons of set " .. a.weapon_set) end
			return
		end
		local gem = a.index and (g.gemList[a.index] or fail("There is no gem " .. a.index .. " in this group"))
		if a.add then
			if not gem and supports(g) >= MAX_SUPPORTS then fail("This skill already has " .. MAX_SUPPORTS .. " supports: replace one") end
			local new = newGem(findGem(a.add, true), a.level, a.quality)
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
local function warnings(gem, g)
	local ge, env, out, seen = effect(gem), build.calcsTab.mainEnv, array({}), {}
	local function add(kind, text, on) if not seen[kind .. text] then seen[kind .. text] = true; out[#out + 1] = { kind = kind, text = text, on = on } end end
	local mods = new("ModList"):ModList()
	pcall(build.calcsTab.calcs.mergeSkillInstanceMods, env, mods, { grantedEffect = ge, level = gem.level or 1, quality = gem.quality or 0, srcInstance = gem, gemData = gem.gemData })
	for _, m in ipairs(mods) do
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
	return calcs.getMiscCalculator(build)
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
-- Another skill holds this lineage support already
local function lineageElsewhere(gem, i)
	if not (effect(gem) or {}).isLineage then return end
	for k, g in ipairs(build.skillsTab.socketGroupList) do
		if k ~= i then for _, x in ipairs(g.gemList) do if gemName(x) == gemName(gem) then return { kind = "lineage_used", text = gemName(gem) .. " is a Lineage support already used in " .. label(k), group = k } end end end
	end
end
local function allWarnings(gem, g, i)
	local w = warnings(gem, g)
	local l = lineageElsewhere(gem, i)
	if l then table.insert(w, 1, l) end
	return w
end
-- The gem's place in the group must hold the gem already. met and unmet: the skill's DPS with the gem's own conditions all true, and all false
local function bothWays(calc, gem, dps)
	local names, mods = array({}), new("ModList"):ModList()
	for _, w in ipairs(warnings(gem, { gemList = {} })) do if w.kind == "needs" then names[#names + 1] = w.text end end
	pcall(build.calcsTab.calcs.mergeSkillInstanceMods, build.calcsTab.mainEnv, mods, { grantedEffect = effect(gem), level = gem.level or 1, quality = gem.quality or 0, srcInstance = gem, gemData = gem.gemData })
	local any = false
	for _, m in ipairs(mods) do any = any or depends(m) end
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
	return math.max(1, o.ProjectileCount or 1) * (1 + (tonumber(o.ChainMax) or 0) + (tonumber(o.PierceCount) or 0)) * math.max(1, o.StrikeTargets or 1)
end
local function worthOf(o, mode)
	local r = o.AreaOfEffectRadiusMetres or 0
	return (o.CombinedDPS or 0) * (mode == "farm" and (r > 0 and r * r or 1) * reached(o) or 1)
end
local MODES = { boss = true, farm = true }

-- Every support that fits the group, by what it does to that skill
function M.suggest_gems(a)
	need()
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
		local base, baseWorth, lacks = pick(o), worthOf(o, mode), lacking(calc)
		base.Targets = reached(o)
		local inside, cands = {}, {}
		for _, gem in ipairs(g.gemList) do inside[gemName(gem)] = true end
		for _, gd in pairs(build.data.gems) do
			local ge = gd.grantedEffect
			if ge and ge.support and not ge.fromItem and not ge.fromTree and not ge.legacy and not inside[gd.name] then
				for _, s in ipairs(active) do if calcLib.canGrantedEffectSupportActiveSkill(ge, s) then inside[gd.name] = true; cands[#cands + 1] = gd; break end end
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
		for _, gd in ipairs(cands) do
			local gem = newGem(gd)
			local out = with(gem, function() return calc({}, false, fast) end)
			if out then
				ranked[#ranked + 1] = { gd = gd, worth = worthOf(out, mode) }
				-- Good for something in this build that PoB gives no number for
				if math.abs(worthOf(out, mode) / baseWorth - 1) < 0.0005 then
					local w = allWarnings(gem, g, at0)
					for _, x in ipairs(w) do if x.kind == "not_counted" then uncounted[#uncounted + 1] = { name = gd.name, color = gd.grantedEffect.color, lineage = gd.grantedEffect.isLineage or nil, warnings = w, text = type(gd.grantedEffect.description) == "string" and clean(gd.grantedEffect.description) or nil }; break end end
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
				if worthOf(out, mode) <= baseWorth * 1.0005 then return end
				local p, both = pick(out), bothWays(calc, gem, num(out.CombinedDPS or 0))
				p.Targets = reached(out)
				rows[#rows + 1] = { name = gd.name, dps = p.CombinedDPS, ehp = p.TotalEHP, mana = num((out.ManaCost or 0) - (o.ManaCost or 0)), color = ge.color, lineage = ge.isLineage or nil, worse = broken(p, base), text = type(ge.description) == "string" and clean(ge.description) or nil,
					value = num((worthOf(out, mode) / baseWorth - 1) * 100), met = both.met, unmet = both.unmet, conditions = both.conditions, stats = p, warnings = allWarnings(gem, g, at0), weapon_sets = lacksMore(lacking(calc), lacks) }
			end)
		end
		table.sort(rows, function(x, y) if x.value ~= y.value then return x.value > y.value end return x.name < y.name end)
		local current = array({})
		for i = #g.gemList, 1, -1 do
			local gem = g.gemList[i]
			if (effect(gem) or {}).support and gem.enabled ~= false then
				local both = bothWays(calc, gem, base.CombinedDPS)
				table.remove(g.gemList, i)
				local fine, out = pcall(calc, {}, false)
				table.insert(g.gemList, i, gem)
				if fine then
					local p, counted = pick(out), false
					for _, k in ipairs({ "CombinedDPS", "TotalEHP", "AreaOfEffectRadiusMetres", "Duration", "HitRate", "Life", "Mana", "SpiritUnreserved", "CritChance" }) do counted = counted or math.abs((p[k] or 0) - (base[k] or 0)) > 0.005 end
					local w = allWarnings(gem, g, at0)
					if not counted then
						local said = false
						for _, x in ipairs(w) do said = said or x.kind == "not_counted" end
						if not said then w[#w + 1] = { kind = "not_counted", text = "PoB changes no number for it: " .. (table.concat(gemLines(gem), "; "):gsub("^$", clean(effect(gem).description))) } end
					end
					table.insert(current, 1, { index = i, name = gemName(gem), loses = num((out.CombinedDPS or 0) - base.CombinedDPS), counted = counted, stats = p,
						met = num(both.met - (out.CombinedDPS or 0)), unmet = num(both.unmet - (out.CombinedDPS or 0)), conditions = both.conditions, warnings = w })
				end
			end
		end
		if #rows == 0 and not note then note = "None of the " .. #cands .. " supports that fit makes a number of this skill better in PoB" end
		return { group = at0, skill = label(at0), weapon_set = build.skillsTab:GetSocketGroupWeaponSet(g), mode = mode, replace = a.replace, dps = base.CombinedDPS, stats = base, full = not a.replace and supports(g) >= MAX_SUPPORTS, tested = #cands, results = rows, not_counted = uncounted, current = current, note = note, config = M.describe.config() }
	end)
end

-- One gem change, computed without making it: the skill before and after
function M.try_gem(a)
	need()
	return asMain(a.group or build.mainSocketGroup, function(g)
		local i = a.group or build.mainSocketGroup
		local calc, o = fresh()
		local before, lacks = pick(o), lacking(calc)
		local at = a.index or #g.gemList + 1
		local old, gem = g.gemList[at], nil
		if a.index and not old then fail("There is no gem " .. a.index .. " in this group") end
		if a.add then
			if not old and supports(g) >= MAX_SUPPORTS then fail("This skill already has " .. MAX_SUPPORTS .. " supports: give the index of the one to replace") end
			gem = newGem(findGem(a.add, true), a.level, a.quality)
			local fits = false
			for _, s in ipairs(g.displaySkillList or {}) do fits = fits or calcLib.canGrantedEffectSupportActiveSkill(effect(gem), s) end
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
		local both = bothWays(calc, gem, after.CombinedDPS or 0)
		return { group = i, skill = label(i), index = at, name = gemName(gem), instead_of = old and gemName(old) or nil, before = before, after = after, met = both.met, unmet = both.unmet, conditions = both.conditions,
			worse = broken(after, before), warnings = (effect(gem) or {}).support and allWarnings(gem, g, i) or array({}), weapon_sets = lacksMore(lacking(calc), lacks), config = M.describe.config() }
	end)
end
-- What one more level and 20% quality do, gem by gem
function M.gem_upgrades(a)
	need()
	return asMain(a.group or build.mainSocketGroup, function(g)
		local i = a.group or build.mainSocketGroup
		if g.source then fail("An item or passive grants this skill: its gem cannot be raised") end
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
				rows[#rows + 1] = { index = k, name = gemName(gem), what = what, from = gem[what] or 0, to = to, dps = p.CombinedDPS or 0, ehp = p.TotalEHP or 0, stats = p, worse = broken(p, base) }
			end
			if gem.enabled ~= false and ge.levels then
				if #ge.levels > 1 and (gem.level or 1) < #ge.levels then row("level", (gem.level or 1) + 1) end
				if not ge.support and (gem.quality or 0) < 20 then row("quality", 20) end
			end
		end
		table.sort(rows, function(x, y) if x.dps ~= y.dps then return x.dps > y.dps end if x.ehp ~= y.ehp then return x.ehp > y.ehp end return x.index < y.index end)
		return { group = i, skill = label(i), stats = base, results = rows, note = "A skill gem above level 20 needs corruption, or gear and passives that add levels" }
	end)
end

-- ---------- items
local function slots()
	local out = {}
	for _, s in ipairs(build.itemsTab.orderedSlots) do
		if (s.nodeId and build.spec.allocNodes[s.nodeId]) or (not s.nodeId and s:IsShown()) then out[#out + 1] = s end
	end
	return out
end
local function itemLines(item)
	local out = array({})
	for _, k in ipairs({ "enchantModLines", "runeModLines", "implicitModLines", "explicitModLines" }) do
		for _, l in ipairs(item[k] or {}) do if l.line then out[#out + 1] = clean(l.line) end end
	end
	return out
end
local describeItem
function describeItem(s)
	local item = build.itemsTab.items[s.selItemId or 0]
	local out = { slot = s.slotName, label = s.nodeId and "Jewel" or s.slotName, name = item and clean(item.title or item.name) or nil, base = item and item.baseName or nil, type = item and item.type or nil, rarity = item and item.rarity or nil, lines = item and itemLines(item) or nil }
	if not item then return out end
	-- An imported item has its runes only as enchant lines, without their names
	out.sockets, out.runes, out.jewels, out.enchants = (item.itemSocketCount or 0) > 0 and item.itemSocketCount or nil, array({}), array({}), array({})
	for i = 1, item.itemSocketCount or 0 do local r = item.runes and item.runes[i]; if r and r ~= "None" then table.insert(out.runes, r) end end
	for _, l in ipairs(item.enchantModLines or {}) do table.insert(out.enchants, clean(l.line)) end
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
		out[#out + 1] = { text = line, counted = mods ~= nil and #mods > 0 and not extra }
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
	return item
end
local function fits(item, only)
	local out = {}
	for _, s in ipairs(slots()) do
		if (not only or s.slotName == only) and build.itemsTab:IsItemValidForSlot(item, s.slotName) then out[#out + 1] = s end
	end
	if #out == 0 then fail(only and "This item does not fit " .. only or "No slot of this build takes this item") end
	return out
end

function M.try_item(a)
	need()
	local item, base = readItem(a), pick(build.calcsTab.mainOutput)
	local calc, rows = build.calcsTab:GetMiscCalculator(), array({})
	for _, s in ipairs(fits(item, a.slot)) do
		local old, after = build.itemsTab.items[s.selItemId or 0], pick(calc({ repSlotName = s.slotName, repItem = item }))
		rows[#rows + 1] = { slot = s.slotName, label = s.nodeId and "Jewel" or s.slotName, replaces = old and clean(old.title or old.name) or nil, after = after, worse = broken(after, base) }
	end
	table.sort(rows, function(x, y) if x.after.CombinedDPS ~= y.after.CombinedDPS then return (x.after.CombinedDPS or 0) > (y.after.CombinedDPS or 0) end return (x.after.TotalEHP or 0) > (y.after.TotalEHP or 0) end)
	return { name = clean(item.title or item.name), base = item.baseName, rarity = item.rarity, lines = itemLines(item), before = base, slots = rows }
end
function M.equip_item(a)
	local at
	local state = change(function()
		local item = readItem(a)
		local open = fits(item, a.slot)
		local s = open[1]
		-- An empty one first, but never a lone weapon in the other hand
		for _, o in ipairs(open) do if (o.selItemId or 0) == 0 and not o.slotName:find("^Weapon") then s = o; break end end
		at = s.slotName
		build.itemsTab:AddItem(item, true)
		s:SetSelItemId(item.id)
		build.itemsTab:PopulateSlots()
	end)
	state.equipped = at
	return state
end
function M.remove_item(a)
	return change(function()
		for _, s in ipairs(slots()) do if s.slotName == a.slot then s:SetSelItemId(0); build.itemsTab:PopulateSlots(); return end end
		fail("There is no slot " .. tostring(a.slot))
	end)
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
		slot = build.itemsTab.slots[a.slot]
		item = slot and build.itemsTab.items[slot.selItemId or 0] or fail("There is no item in " .. tostring(a.slot))
	end
	local res = { lines = tooltipLines(item, slot), rarity = item.rarity }
	local held = slot and (slot.slotName:find("^Weapon %d Swap") and 2 or slot.slotName:find("^Weapon %d Set 3") and 3 or slot.slotName:find("^Weapon") and 1)
	if held and held ~= build.calcsTab.mainEnv.weaponSet then res.other_set = held
	elseif slot then
		local calc = build.calcsTab:GetMiscCalculator()
		res.now, res.without = pick(build.calcsTab.mainOutput), pick(calc({ repSlotName = slot.slotName }))
	end
	return res
end
-- Every unique that fits a slot, by what it does to this build; rolls are the middle of their range
function M.uniques(a)
	need()
	local slot
	for _, s in ipairs(slots()) do if s.slotName == a.slot then slot = s end end
	if not slot then fail("There is no slot " .. tostring(a.slot)) end
	local calc, base, rows, q = build.calcsTab:GetMiscCalculator(), pick(build.calcsTab.mainOutput), array({}), (a.query or ""):lower()
	local charm = slot.slotName:find("^Charm") ~= nil
	local worn, giver = {}, charm and charmSource()
	if charm then
		for _, s in ipairs(slots()) do
			local item = s.slotName:find("^Charm") and s ~= slot and build.itemsTab.items[s.selItemId or 0]
			if item then worn[((item.rarity == "UNIQUE" or item.rarity == "RELIC") and item.title or item.baseName):lower()] = true end
		end
	end
	local function row(key, u, text)
		if not build.itemsTab:IsItemValidForSlot(u, slot.slotName) then return end
		local id = key and u.title or u.baseName
		local grants = giver and charmGrants(id) or nil
		local words = { key or u.baseName, clean(table.concat(itemLines(u), "\n")) }
		for _, g in ipairs(grants or {}) do words[#words + 1] = g.text end
		if not table.concat(words, "\n"):lower():find(q, 1, true) then return end
		local fine, out = pcall(calc, { repSlotName = slot.slotName, repItem = u })
		if not fine then return end
		local p = pick(out)
		rows[#rows + 1] = { unique = key, text = text, name = clean(u.title or u.name), base = u.baseName, type = u.type, level = u.requirements and u.requirements.level or 0, dps = p.CombinedDPS or 0, ehp = p.TotalEHP or 0, worse = broken(p, base), grants = grants, already = grants and worn[id:lower()] or nil }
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
	local by = a.goal == "ehp" and "ehp" or "dps"
	local second = by == "ehp" and "dps" or "ehp"
	table.sort(rows, function(x, y)
		if x[by] ~= y[by] then return x[by] > y[by] end
		if x[second] ~= y[second] then return x[second] > y[second] end
		return x.name < y.name
	end)
	local total = #rows
	for i = total, 61, -1 do rows[i] = nil end
	return { slot = a.slot, dps = base.CombinedDPS or 0, ehp = base.TotalEHP or 0, total = total, results = rows }
end

-- ---------- making and changing an item: a draft is PoB's own item text, the build changes only when it is equipped
local NONE = "None"
local function slotNamed(name)
	for _, s in ipairs(slots()) do if s.slotName == name then return s end end
	fail("There is no slot " .. tostring(name))
end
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
	for id in pairs(item.affixes) do for _, have in ipairs(ids) do if id == have then for _, t in ipairs(item.affixes[id].tags or {}) do tags[t] = true end end end end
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
		corruptions = array({}), can_corrupt = next(corruptions(item)) ~= nil, prefixes = array({}), suffixes = array({}), rolls = array({}), mods = array({}) }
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
	local item, slot = draftItem(a), a.slot and slotNamed(a.slot) or nil
	if slot and not build.itemsTab:IsItemValidForSlot(item, slot.slotName) then fail("This item does not fit " .. slot.slotName) end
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
	return describeDraft(item, slot)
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
		r.name, r.text, r.dps, r.ehp, r.worse = name, text, p.CombinedDPS or 0, p.TotalEHP or 0, broken(p, pick(build.calcsTab.mainOutput))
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
		local found, there = {}, {}
		local function shape(line) return (clean(line):gsub("%(%-?[%d%.]+%-%-?[%d%.]+%)", "#"):gsub("%d[%d%.]*", "#")) end
		if kind == "mod" then for _, l in ipairs(item.explicitModLines) do there[shape(l.line)] = true end end
		for id, mod in pairs(item.affixes) do
			if (kind == "mod" and (mod.type == "Prefix" or mod.type == "Suffix") or mod.type:lower() == kind) and not groups[mod.group] and not (#mod == 1 and there[shape(mod[1])]) and item:GetModSpawnWeight(mod, tags) > 0 then
				local key = mod.type .. ":" .. tostring(mod.group) .. ":" .. table.concat(mod.statOrder or {}, ",")
				local wear, old = math.floor(mod.level * 0.8) <= build.characterLevel, found[key]
				if not old or (wear and not old.wear) or (wear == old.wear and (wear and mod.level > old.mod.level or not wear and mod.level < old.mod.level)) or (wear == old.wear and mod.level == old.mod.level and id > old.id) then found[key] = { id = id, mod = mod, wear = wear } end
			end
		end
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
	local by, second = a.goal == "ehp" and "ehp" or "dps", a.goal == "ehp" and "dps" or "ehp"
	table.sort(rows, function(x, y)
		if x[by] ~= y[by] then return x[by] > y[by] end
		if x[second] ~= y[second] then return x[second] > y[second] end
		return x.name < y.name
	end)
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
	return change(function() build.characterLevel = math.max(1, math.min(100, math.floor(tonumber(a.level) or 1))); build.characterLevelAutoMode = false end)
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
			local name, list = nil, {}
			for _, gem in ipairs(g.gemList) do if (effect(gem) or {}).support then list[#list + 1] = gemName(gem) elseif not name then name = gemName(gem) end end
			if name then
				local key, i = name, 1
				while t.gems[key] do i = i + 1; key = name .. " #" .. i end
				t.gems[key] = list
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
	local ok, other = pcall(function() open({ xml = xml, name = "other" }); return picture() end)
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
		local add, remove = without(o, m), without(m, o)
		if not m or not o or #add + #remove > 0 then table.insert(r.gems, { skill = name, only = not m and "other" or not o and "now" or nil, add = add, remove = remove }) end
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
	r.same = #r.refund + #r.take + #r.attributes + #r.gems + #r.items + #r.stats + #r.config == 0
	return r
end
M.describe = { groups = describeGroups, items = describeItems, weapons = describeWeapons, sets = describeSets, charms = describeCharms, config = describeConfig }

function M.version() return { pob = launch.versionNumber } end

function Studio_call(fn, args)
	local ok, res = xpcall(function() return (M[fn] or fail("Unknown function " .. tostring(fn)))(json.decode(args) or {}) end, function(e)
		return type(e) == "string" and e:match("^[%w_/\\. ]+%.lua:%d+") and debug.traceback(e) or tostring(e)
	end)
	return json.encode(ok and { ok = true, result = res } or { ok = false, error = tostring(res) })
end
