-- Our bridge into Path of Building. Studio_call(name, json) is the only entry; it returns JSON and never throws.
-- Every number comes from PoB's own calculation.
local json = require("dkjson")
local M, undo = {}, {}
local name

local STATS = { "CombinedDPS", "TotalEHP", "Life", "EnergyShield", "Mana", "Spirit", "SpiritUnreserved", "FireResist", "ColdResist",
	"LightningResist", "ChaosResist", "Armour", "Evasion", "BlockChance", "CritChance", "Speed", "Str", "Dex", "Int", "ReqStr", "ReqDex", "ReqInt" }
local ATTR = { str = 1, dex = 2, int = 3 }

local function fail(msg) error(msg, 0) end
local function num(v) if type(v) == "number" and v == v and math.abs(v) < math.huge then return math.floor(v * 100 + 0.5) / 100 end end
local function clean(s) return (tostring(s or ""):gsub("%^x%x%x%x%x%x%x", ""):gsub("%^%d", "")) end
local function array(t) return setmetatable(t, { __jsontype = "array" }) end
local function recalc() build.buildFlag = true; runCallback("OnFrame") end
local function need() if not name then fail("No build is open. Load or create one first.") end end
local function pick(out)
	local t = {}
	for _, k in ipairs(STATS) do t[k] = num(out[k]) or (type(out.MainHand) == "table" and num(out.MainHand[k])) or nil end
	return t
end
local function snapshot() return { xml = build:SaveDB("studio"), name = name } end
local function open(s)
	loadBuildFromXML(s.xml, s.name)
	if not build.spec or launch.promptMsg then launch.promptMsg = nil; fail("PoB could not load this build") end
	name = s.name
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

function M.load(a)
	local xml = a.xml
	if not xml and a.code then
		local raw = common.base64.decode((a.code:gsub("%s", ""):gsub("-", "+"):gsub("_", "/")))
		xml = raw and Inflate(raw)
	end
	if not xml or not xml:find("<PathOfBuilding2", 1, true) or not xml:find("<Build[%s>/]") then fail("This is not a Path of Building code for PoE2") end
	return replace(function() open({ xml = xml, name = a.name or "Imported build" }) end)
end

function M.state()
	if not name then return { open = false } end
	local spec = build.spec
	local used, asc = spec:CountAllocNodes()
	local nodes, sets, texts, skills = array({}), {}, {}, array({})
	for id, n in pairs(spec.allocNodes) do
		nodes[#nodes + 1] = id
		if (n.allocMode or 0) > 0 then sets[tostring(id)] = n.allocMode end
		if n.isAttribute then texts[tostring(id)] = n.dn end
	end
	table.sort(nodes)
	for i, g in ipairs(build.skillsTab.socketGroupList) do skills[i] = clean(g.displayLabel or g.label) end
	return {
		open = true, name = name, class = spec.curClassName, ascendancy = spec.curAscendClassName, level = build.characterLevel,
		tree = spec.treeVersion, stats = pick(build.calcsTab.mainOutput), nodes = nodes, weapon_sets = sets, attributes = texts,
		points = { used = used, ascendancy = asc, at_level = build.characterLevel - 1 + build.maxWeaponSets }, skills = skills, main_skill = build.mainSocketGroup, undo = #undo,
		groups = M.describe.groups(), items = M.describe.items(),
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

-- Tree changes that are put back afterwards
local function dry(f)
	need()
	local spec, state = build.spec, build.spec:CreateUndoState()
	local ok, res = pcall(f)
	spec:RestoreUndoState(state)
	spec:BuildAllDependsAndPaths()
	recalc()
	if not ok then error(res, 0) end
	return res
end
local function edit(a)
	setAttribute(a.attribute)
	for _, id in ipairs(a.remove or {}) do drop(node(id)) end
	-- Nearest first: a set of connected passives is then taken along its own links, not along another way of PoB's
	local left = {}
	for _, id in ipairs(a.add or {}) do left[#left + 1] = node(id) end
	while #left > 0 do
		local at = 1
		for i, n in ipairs(left) do if (n.pathDist or 1000) < (left[at].pathDist or 1000) then at = i end end
		take(table.remove(left, at))
	end
end

function M.try(a)
	local before, had = pick(build.calcsTab.mainOutput), allocated()
	return dry(function()
		edit(a); recalc()
		local now = allocated()
		return { before = before, after = pick(build.calcsTab.mainOutput), added = diff(now, had), removed = diff(had, now) }
	end)
end
function M.change(a)
	need()
	if #(a.add or {}) + #(a.remove or {}) == 0 then fail("Give the passives to add or remove") end
	local had, before = allocated(), pick(build.calcsTab.mainOutput)
	local s = change(function() edit(a) end)
	local now = allocated()
	s.before, s.added, s.removed = before, diff(now, had), diff(had, now)
	if #s.added + #s.removed == 0 then table.remove(undo); s.undo = #undo end
	return s
end
function M.main_skill(a)
	return change(function()
		if not build.skillsTab.socketGroupList[a.group] then fail("There is no skill group " .. tostring(a.group)) end
		build.mainSocketGroup = a.group
	end)
end
function M.undo()
	if #undo == 0 then fail("Nothing to undo") end
	local now, ok, err = snapshot(), pcall(open, undo[#undo])
	if not ok then open(now); error(err, 0) end
	table.remove(undo)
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

-- A plan for the points: first the best path per point, then many rounds of taking a few points back and spending them
-- again, keeping what is better, until the time is up. Changes nothing: the caller applies add and remove.
function M.plan(a)
	need()
	local goal = GOALS[a.goal or "dps"] or fail("goal is dps, ehp or balanced")
	local points, respec, reach = math.max(a.points or 0, 0), math.min(math.max(a.respec or 0, 0), 40), a.reach or 7
	if points + respec == 0 then fail("Give points to spend or points to move") end
	local spec, base, had = build.spec, pick(build.calcsTab.mainOutput), allocated()
	if goal[1] > 0 and (base.CombinedDPS or 0) <= 0 then fail("The main skill does no damage in PoB, so there is no DPS to raise. Choose the main skill first.") end
	local function score(o) return goal[1] * math.log(math.max(o.CombinedDPS or 0, 1e-6)) + goal[2] * math.log(math.max(o.TotalEHP or 0, 1e-6)) end
	local start, budget = score(base), spec:CountAllocNodes() + points
	local calcs, rounds, seed, worth = 0, 0, 20251206, {}
	local clock = os.clock()
	local stop = clock + math.min(math.max(a.seconds or 10, 1), 60)
	-- PoB keeps one calculator per drawn frame: the trees tried here need their own
	local function fresh() return build.calcsTab.calcs.getMiscCalculator(build) end
	local function random() seed = (seed * 16807) % 2147483647; return seed / 2147483647 end
	local function leaves(pred)
		local out = {}
		for _, n in pairs(spec.allocNodes) do
			if (n.type == "Normal" or n.type == "Notable" or n.type == "Keystone") and not n.ascendancyName and not n.isFreeAllocate and (n.allocMode or 0) == 0 and #n.depends == 1 and (not pred or pred(n)) then out[#out + 1] = n end
		end
		table.sort(out, function(x, y) return x.id < y.id end)
		return out
	end
	local function moved() local c = 0; for id in pairs(had) do if not spec.allocNodes[id] then c = c + 1 end end return c end
	-- Spends what is left. worth remembers what a passive gave last time, so only the promising ones are computed again
	local function fill(noise, till)
		while true do
			local left = budget - spec:CountAllocNodes()
			if left <= 0 or os.clock() > till then return end
			local calc, o = fresh()
			local nowOut = pick(o)
			local now, floor, cands, best, tried = score(nowOut), {}, {}, nil, 0
			for k, v in pairs(base) do floor[k] = math.min(v, nowOut[k] or v) end
			floor.ReqStr, floor.ReqDex, floor.ReqInt = nowOut.ReqStr, nowOut.ReqDex, nowOut.ReqInt
			for _, n in pairs(spec.nodes) do
				if not n.alloc and n.path and n.pathDist and n.pathDist >= 1 and n.pathDist <= math.min(left, reach) and not n.ascendancyName and not n.isQuestReward and not n.isOnlyWeaponSet
					and (n.type == "Notable" or n.type == "Keystone" or n.type == "Normal") and not n.isAttribute then
					local w = 1 + noise * random()
					cands[#cands + 1] = { n = n, w = w, up = (worth[n.id] and random() > noise * 0.04) and worth[n.id] / n.pathDist * w or math.huge }
				end
			end
			table.sort(cands, function(x, y) if x.up ~= y.up then return x.up > y.up end return x.n.id < y.n.id end)
			for _, c in ipairs(cands) do
				if best and tried >= 10 and c.up <= best.v then break end
				if os.clock() > till and best then break end
				local add = {}
				for _, p in ipairs(c.n.path) do add[p] = true end
				local out = calc({ addNodes = add })
				calcs, tried = calcs + 1, tried + 1
				local gain = score(out) - now
				worth[c.n.id] = gain
				local v = gain / c.n.pathDist * c.w
				if gain > 1e-7 and (not best or v > best.v) and #broken(pick(out), floor) == 0 then best = { n = c.n, v = v } end
			end
			if not best then return end
			spec:AllocNode(best.n)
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
		local asIs = spec:CreateUndoState()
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
		fill(0, math.max(stop, clock + 20))
		local top, state = judge(), spec:CreateUndoState()
		-- Leaving the build alone always counts: a plan that lowers a defence is worse than none
		if top <= start then top, state = start, asIs; spec:RestoreUndoState(state); spec:BuildAllDependsAndPaths() end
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
		return { diff(now, had), diff(had, now) }
	end)
	local add, remove = found[1], found[2]
	local res = { before = base, points_left = 0, calculations = calcs, rounds = rounds, seconds = num(os.clock() - clock), attribute = a.attribute or "str" }
	-- The numbers shown are those of the finished tree, computed the way the build will be
	local final = (#add + #remove > 0) and M.try({ add = add, remove = remove, attribute = a.attribute }) or nil
	if not final or score(final.after) <= start + 1e-6 or #broken(final.after, base) > 0 then
		res.add, res.remove, res.after, res.steps, res.worse, res.note = array({}), array({}), base, array({}), array({}), "Nothing better was found that keeps EHP, Life + ES, resistances, Spirit and attributes"
		return res
	end
	res.add, res.remove, res.after, res.worse = final.added, final.removed, final.after, broken(final.after, base)
	res.points_left = points + #final.removed - #final.added
	-- Steps: each notable with the way to it, the most per point first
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
			gems[k] = { name = gemName(gem), level = gem.level, quality = gem.quality, enabled = gem.enabled ~= false, support = ge.support or false, color = ge.color, text = type(ge.description) == "string" and clean(ge.description) or nil }
		end
		out[i] = { label = clean(g.displayLabel or g.label), enabled = g.enabled ~= false, source = g.source and true or nil, gems = gems }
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

-- Every support that fits the group, by what it does to that skill's damage in PoB
function M.suggest_gems(a)
	need()
	local g, main = group(a.group or build.mainSocketGroup), build.mainSocketGroup
	local active = g.displaySkillList or {}
	if #active == 0 then fail("This group has no skill to support") end
	local replace = a.replace and (g.gemList[a.replace] or fail("There is no gem " .. a.replace .. " in this group"))
	if replace and not (effect(replace) or {}).support then fail("Only a support can be replaced") end
	local list = {}
	for i, gem in ipairs(g.gemList) do list[i] = gem end
	build.mainSocketGroup = a.group or main
	local ok, res = pcall(function()
		local calc, o = build.calcsTab:GetMiscCalculator()
		local note
		if (o.CombinedDPS or 0) <= 0 then
			build.mainSocketGroup = main
			calc, o = build.calcsTab:GetMiscCalculator()
			note = "This skill does no damage itself: measured by the main skill's DPS"
			if (o.CombinedDPS or 0) <= 0 then fail("PoB computes no damage for this skill or the main skill") end
		end
		local base, inside, cands = pick(o), {}, {}
		for _, gem in ipairs(g.gemList) do inside[gemName(gem)] = true end
		for _, gd in pairs(build.data.gems) do
			local ge = gd.grantedEffect
			if ge and ge.support and not ge.fromItem and not ge.fromTree and not ge.legacy and not inside[gd.name] then
				for _, s in ipairs(active) do if calcLib.canGrantedEffectSupportActiveSkill(ge, s) then inside[gd.name] = true; cands[#cands + 1] = gd; break end end
			end
		end
		table.sort(cands, function(x, y) return x.name < y.name end)
		local at = a.replace or #g.gemList + 1
		local function with(gd, ...)
			local old = g.gemList[at]
			g.gemList[at] = newGem(gd)
			local fine, out = pcall(calc, {}, false, ...)
			g.gemList[at] = old
			return fine and out or nil
		end
		local fast, ranked = { nodeAlloc = true, requirementsItems = true, requirementsGems = true, skipEHP = true }, {}
		for _, gd in ipairs(cands) do
			local out = with(gd, fast)
			if out then ranked[#ranked + 1] = { gd = gd, dps = out.CombinedDPS or 0 } end
		end
		table.sort(ranked, function(x, y) if x.dps ~= y.dps then return x.dps > y.dps end return x.gd.name < y.gd.name end)
		local rows = array({})
		for i = 1, math.min(16, #ranked) do
			local gd = ranked[i].gd
			local out = with(gd)
			if out and (out.CombinedDPS or 0) > base.CombinedDPS * 1.0005 then
				local p, ge = pick(out), gd.grantedEffect
				rows[#rows + 1] = { name = gd.name, dps = p.CombinedDPS, ehp = p.TotalEHP, mana = num((out.ManaCost or 0) - (o.ManaCost or 0)), color = ge.color, lineage = ge.isLineage or nil, worse = broken(p, base), text = type(ge.description) == "string" and clean(ge.description) or nil }
			end
		end
		table.sort(rows, function(x, y) if x.dps ~= y.dps then return x.dps > y.dps end return x.name < y.name end)
		local current = array({})
		for i = #g.gemList, 1, -1 do
			local gem = g.gemList[i]
			if (effect(gem) or {}).support and gem.enabled ~= false then
				table.remove(g.gemList, i)
				local fine, out = pcall(calc, {}, false)
				table.insert(g.gemList, i, gem)
				if fine then table.insert(current, 1, { index = i, name = gemName(gem), loses = num((out.CombinedDPS or 0) - base.CombinedDPS) }) end
			end
		end
		return { group = a.group or main, replace = a.replace, dps = base.CombinedDPS, full = not a.replace and supports(g) >= MAX_SUPPORTS, tested = #cands, results = rows, current = current, note = note }
	end)
	build.mainSocketGroup = main
	for i = #g.gemList, 1, -1 do g.gemList[i] = nil end
	for i, gem in ipairs(list) do g.gemList[i] = gem end
	recalc()
	if not ok then error(res, 0) end
	return res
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
local function describeItems()
	local out = array({})
	for _, s in ipairs(slots()) do
		local item = s.selItemId and build.itemsTab.items[s.selItemId]
		out[#out + 1] = { slot = s.slotName, label = s.nodeId and "Jewel" or s.slotName, name = item and clean(item.title or item.name) or nil, base = item and item.baseName or nil, rarity = item and item.rarity or nil, lines = item and itemLines(item) or nil }
	end
	return out
end
local function readItem(text)
	text = tostring(text or ""):gsub("\r", "")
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
	local item, base = readItem(a.text), pick(build.calcsTab.mainOutput)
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
		local item = readItem(a.text)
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
function M.level(a)
	return change(function() build.characterLevel = math.max(1, math.min(100, math.floor(tonumber(a.level) or 1))); build.characterLevelAutoMode = false end)
end
M.describe = { groups = describeGroups, items = describeItems }

function M.version() return { pob = launch.versionNumber } end

function Studio_call(fn, args)
	local ok, res = xpcall(function() return (M[fn] or fail("Unknown function " .. tostring(fn)))(json.decode(args) or {}) end, function(e)
		return type(e) == "string" and e:match("^[%w_/\\. ]+%.lua:%d+") and debug.traceback(e) or tostring(e)
	end)
	return json.encode(ok and { ok = true, result = res } or { ok = false, error = tostring(res) })
end
