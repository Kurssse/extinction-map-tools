let challenges = [];        
let mapData = null;         
let usedChallenges = JSON.parse(localStorage.getItem("usedChallenges") || "[]"); 
let exodusConduitOrder = JSON.parse(localStorage.getItem("exodusConduitOrder") || "[]");
const spawnTableCache = new Map();
let spawnTableRequestId = 0;
let activeView = "challenge";
const maydayUgvCycles = new Set();
const maydayUgvCycleLabels = { 5: "Area 2 Hive 2", 6: "Area 2 Hive 3" };

const exodusConduits = [
    { value: "conduit_gas_station_1", label: "Gas Station 1", area: 0 },
    { value: "conduit_gas_station_2", label: "Gas Station 2", area: 0 },
    { value: "conduit_parking_1", label: "Parking 1", area: 1 },
    { value: "conduit_parking_2", label: "Parking 2", area: 1 },
    { value: "conduit_rooftop_1", label: "Rooftop 1", area: 2 },
    { value: "conduit_rooftop_2", label: "Rooftop 2", area: 2 }
];

const spawnCycleDisplayRules = {
    point_of_contact: {
        regular: { names: { 15: "Escape" }, hidden: [16] },
        chaos: { hidden: [7] }
    },
    nightfall: {
        regular: { names: { 15: "Final Breeder" }, hidden: [16] },
        chaos: { hidden: [7] }
    },
    mayday: {
        regular: {
            names: {
                13: "Gas Valves",
                14: "Kraken 1 Charging",
                15: "Kraken 1 Heating",
                16: "Kraken 2 Charging",
                17: "Kraken 2 Heating",
                18: "Kraken 3 Charging",
                19: "Kraken 3 Heating",
                20: "Kraken 4 Charging",
                21: "Kraken 4 Heating"
            },
            hidden: [22, 23]
        },
        chaos: { hidden: [7] }
    },
    awakening: {
        regular: {
            names: {
                6: "Vanguard 1",
                7: "Area 2 Hive 1",
                8: "Area 2 Hive 2",
                9: "Area 2 Hive 3",
                10: "Area 2 Hive 4",
                11: "Area 2 Hive 5",
                12: "Vanguard 2",
                13: "Area 3 Hive 1",
                14: "Area 3 Hive 2",
                15: "Area 3 Hive 3",
                18: "Escape",
                19: "Ark Room"
            },
            hidden: [16, 17],
            before: [[19, 18]]
        },
        chaos: { hidden: [6, 7] }
    },
    exodus: {
        regular: {
            names: {
                1: "Door 1",
                2: "Door 2",
                3: "Door 3",
                4: "Door 4",
                5: "Door 5",
                6: "Generator 1",
                7: "Generator 2",
                8: "Generator 3",
                9: "Generator 4",
                10: "Generator 5",
                11: "Generator 6",
                24: "Left Ancestor",
                25: "Middle Ancestor",
                26: "Right Ancestor",
                27: "Final Stand"
            },
            hidden: [12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23]
        }
    }
};

function loadChallenges(map, difficulty) {
    const path = `challenges/${map}_${difficulty}.json`;
    return fetch(path)
        .then(r => r.json())
        .then(data => challenges = data.challenges)
        .catch(err => {
            console.error("Failed to load JSON:", err);
            challenges = [];
        });
}

function loadMapData(map) {
    return fetch(`maps/${map}.json`)
        .then(r => r.json())
        .then(data => {
            if (document.getElementById("map").value !== map) return data;

            mapData = data;
            populateCycles();
            return data;
        });
}

function parseCsvRow(line) {
    const cells = [];
    let cell = "";
    let inQuotes = false;

    for (let i = 0; i < line.length; i++) {
        const character = line[i];
        if (character === '"') {
            if (inQuotes && line[i + 1] === '"') {
                cell += '"';
                i++;
            } else {
                inQuotes = !inQuotes;
            }
        } else if (character === "," && !inQuotes) {
            cells.push(cell.trim());
            cell = "";
        } else {
            cell += character;
        }
    }

    if (inQuotes) throw new Error("The spawn CSV contains an unclosed quoted field.");
    cells.push(cell.trim());
    return cells;
}

function isCycleTableIndex(tableIndex) {
    return (tableIndex >= 0 && tableIndex <= 399) ||
        (tableIndex >= 1000 && tableIndex <= 1999);
}

function getSpawnTableFilename(map, difficulty, playerSelection) {
    const solo = playerSelection === "1";
    const suffix = solo ? "sp" : "mp";
    const tables = {
        point_of_contact: {
            default: "default_cycle_spawn.csv.csv",
            hardcore: `cycle_spawn_town_hardcore${solo ? "_sp" : ""}.csv.csv`,
            chaos: `chaos_spawn_town_cabin${solo ? "_sp" : ""}.csv.csv`
        },
        nightfall: {
            default: solo ? "cycle_spawn_armory_sp.csv.csv" : "cycle_spawn_armory.csv.csv",
            hardcore: `cycle_spawn_armory_hardcore${solo ? "_sp" : ""}.csv.csv`,
            chaos: `chaos_spawn_armory_compound${solo ? "_sp" : ""}.csv.csv`
        },
        mayday: {
            default: `cycle_spawn_beacon_${suffix}.csv.csv`,
            hardcore: `cycle_spawn_beacon_hardcore_${suffix}.csv.csv`,
            chaos: `chaos_spawn_beacon_cargo_${suffix}.csv.csv`
        },
        awakening: {
            default: solo ? "cycle_spawn_dlc3_sp.csv.csv" : "cycle_spawn_dlc3.csv.csv",
            hardcore: `cycle_spawn_dlc3_hardcore_${suffix}.csv.csv`,
            chaos: `chaos_spawn_dlc3_caverns_03_${suffix}.csv.csv`
        },
        exodus: {
            default: `cycle_spawn_last_${suffix}.csv.csv`,
            hardcore: `cycle_spawn_last_hardcore_${suffix}.csv.csv`,
            chaos: `chaos_spawn_last_main_base_${suffix}.csv.csv`
        }
    };

    return tables[map]?.[difficulty];
}

async function loadSpawnTable(filename) {
    if (spawnTableCache.has(filename)) return spawnTableCache.get(filename);

    const response = await fetch(`spawn_tables/${filename}`);
    if (!response.ok) {
        throw new Error(`Could not load ${filename} (HTTP ${response.status}).`);
    }

    const lines = (await response.text()).replace(/^\uFEFF/, "").split(/\r?\n/);
    if (lines.length < 2) throw new Error("The spawn CSV has no data rows.");

    const rows = lines.slice(1)
        .filter(line => line.trim())
        .map(parseCsvRow)
        .filter(row => {
            if (!/^\d+$/.test(row[0]) || !/^\d+$/.test(row[1])) return false;
            const tableIndex = Number(row[0]);
            const isRelevantIndex = isCycleTableIndex(tableIndex) ||
                (tableIndex >= 600 && tableIndex <= 699) ||
                (tableIndex >= 2000 && tableIndex <= 2099) ||
                (tableIndex >= 3000 && tableIndex <= 3099);
            return isRelevantIndex && Number.isInteger(Number(row[1]));
        });

    const cycleRows = rows.filter(row => isCycleTableIndex(Number(row[0])));
    if (cycleRows.length === 0 || cycleRows.some(row => row.length < 19)) {
        throw new Error("The spawn CSV is missing expected cycle or alien columns.");
    }

    spawnTableCache.set(filename, rows);
    return rows;
}

function populateSpawnCycles(rows, isChaos) {
    const cycleSelect = document.getElementById("spawn-cycle");
    const selectedCycle = cycleSelect.value;
    const cycles = [...new Set(rows
        .filter(row => isCycleTableIndex(Number(row[0])))
        .map(row => Number(row[1])))].sort((a, b) => a - b);
    const map = document.getElementById("map").value;
    const mode = isChaos ? "chaos" : "regular";
    const rules = spawnCycleDisplayRules[map]?.[mode];
    for (const [cycle, beforeCycle] of rules?.before || []) {
        const cycleIndex = cycles.indexOf(cycle);
        const beforeIndex = cycles.indexOf(beforeCycle);
        if (cycleIndex < 0 || beforeIndex < 0) continue;

        const [movedCycle] = cycles.splice(cycleIndex, 1);
        cycles.splice(cycles.indexOf(beforeCycle), 0, movedCycle);
    }
    const availableCycles = [];
    cycleSelect.innerHTML = "";

    for (const cycle of cycles) {
        if (rules?.hidden.includes(cycle)) continue;

        availableCycles.push(cycle);
        const option = document.createElement("option");
        option.value = cycle;
        option.textContent = isChaos
            ? `Cycle ${cycle}`
            : rules?.names[cycle] || mapData?.cycle_names?.[cycle] || `Cycle ${cycle}`;
        cycleSelect.appendChild(option);
    }

    cycleSelect.disabled = availableCycles.length === 0;
    if (availableCycles.includes(Number(selectedCycle))) {
        cycleSelect.value = selectedCycle;
    } else if (availableCycles.length > 0) {
        cycleSelect.value = String(availableCycles[0]);
    }
}

function getSpawnCountSettings(map, difficulty, playerSelection) {
    const playerCount = playerSelection === "uhc" ? 1 : Number(playerSelection);
    const baseMultiplier = map === "point_of_contact" && difficulty !== "chaos"
        ? 0.49
        : playerCount === 1 ? 1 : 0.49;
    const additionalMultiplier = 0.17;
    const multiplier = baseMultiplier + additionalMultiplier * (playerCount - 1);
    const maxActiveAliens = playerCount === 1
        ? Math.ceil(18 * baseMultiplier)
        : 18;

    return { baseMultiplier, additionalMultiplier, multiplier, maxActiveAliens };
}

function scaleAlienCount(count, multiplier) {
    return Math.max(1, Math.trunc(count * multiplier + 0.5));
}

function formatRespawnThreshold(value, multiplier) {
    if (!value.trim()) return "n/a";

    const threshold = Number(value);
    if (!Number.isFinite(threshold)) {
        throw new Error(`Invalid GSC respawn threshold: "${value}".`);
    }

    const integerThreshold = Math.trunc(threshold);
    return integerThreshold < 0
        ? "Disabled"
        : String(scaleAlienCount(integerThreshold, multiplier));
}

function formatRespawnDelay(value, multiplier) {
    if (!value.trim()) return "n/a";

    const delay = Number(value);
    if (!Number.isFinite(delay)) {
        throw new Error(`Invalid GSC respawn delay: "${value}".`);
    }

    return delay < 0
        ? "Disabled"
        : String(Number((delay * multiplier).toFixed(2)));
}

function formatAlienSpawnCounts(row, multiplier, firstTypeColumn = 7) {
    const alienDisplayNames = {
        goon: "scout",
        brute: "hunter",
        spitter: "scorpion",
        minion: "seeker",
        minion_nometeor: "seeker_nometeor",
        locust: "phantom",
        elite: "rhino"
    };
    const types = [];

    for (let column = firstTypeColumn; column + 1 < row.length; column += 2) {
        const type = row[column];
        if (!type) continue;

        const rawCounts = row[column + 1].trim().split(/\s+/);
        if ((rawCounts.length !== 2 && rawCounts.length !== 3) || !rawCounts.every(value => /^\d+$/.test(value))) {
            throw new Error(`Invalid GSC spawn count for ${type}: "${row[column + 1]}".`);
        }

        const counts = rawCounts.map(Number);
        let minimum = counts[0];
        let maximum;
        if (counts[0] < counts[1]) {
            minimum = counts[0];
            maximum = counts[1];
        } else if (counts[1] > counts[0]) {
            minimum = counts[1];
            maximum = counts[0];
        }

        const scaledMinimum = scaleAlienCount(minimum, multiplier);
        const scaledMaximum = maximum === undefined ? scaledMinimum : scaleAlienCount(maximum, multiplier);
        const spawnCount = scaledMinimum === scaledMaximum
            ? String(scaledMinimum)
            : `${scaledMinimum}-${scaledMaximum}`;
        const typeCap = counts.length === 3 && counts[2] > 0
            ? ` (max active: ${scaleAlienCount(counts[2], multiplier)})`
            : "";

        types.push(`${alienDisplayNames[type] || type}: ${spawnCount}${typeCap}`);
    }

    return types.join("; ") || "None listed";
}

function getSpawnEventDescription(map, cycle, eventCycle, activationNotify) {
    if (eventCycle !== 0 && eventCycle !== cycle) return null;

    if (activationNotify.includes("reached_layer_")) {
        return { kind: "layer" };
    }

    if (map === "point_of_contact" && cycle === 15 && eventCycle === 15) {
        if (activationNotify === "chaos_event_1") {
            return {
                kind: "timed",
                label: "Escape trigger wave",
                description: "6s after players activate a new escape choke trigger."
            };
        }
        if (activationNotify === "chaos_event_2") {
            return {
                kind: "timed",
                label: "Recurring escape wave",
                description: "First 5s after escape begins, then every 60s; a special-spawn trigger can force it sooner (subject to a 15s cooldown)."
            };
        }
        return null;
    }

    if (map === "nightfall" && (cycle === 5 || cycle === 15)) {
        const postureMatch = activationNotify.match(/^posture_(\d+)$/);
        if (postureMatch) {
            const postureId = Number(postureMatch[1]);
            const isFirstSpider = cycle === 5;
            const minPostureId = isFirstSpider ? 1 : 11;
            const maxPostureId = isFirstSpider ? 4 : 14;
            if (postureId < minPostureId || postureId > maxPostureId) return null;

            const postureOrdinal = isFirstSpider ? postureId : postureId - 10;
            const ordinalNames = ["first", "second", "third", "fourth"];
            const initialDelay = isFirstSpider ? "90s" : "20s";
            const cooldown = isFirstSpider ? "60-90s" : "15-25s";
            const timing = postureOrdinal === 1
                ? `after a ${initialDelay} initial delay`
                : `after a random ${cooldown} cooldown${postureOrdinal === 4 ? "; posture cycle repeats" : ""}`;
            return {
                kind: "timed",
                label: `Breeder posture event ${postureId}`,
                description: `${ordinalNames[postureOrdinal - 1]} posture event ${timing}.`
            };
        }
        if (cycle === 15 && activationNotify === "elevated_attack_1") {
            return {
                kind: "timed",
                label: "Final Breeder elevated attack",
                description: "Runs during the elevated egg attack when the Breeder reaches half health."
            };
        }
        return null;
    }

    if (map === "awakening" && cycle === 19) {
        const arkMatch = activationNotify.match(/^ark_spawn_(25|50|75)$/);
        if (arkMatch) {
            return {
                kind: "timed",
                label: `Ark Room ${arkMatch[1]}% progression`,
                description: `Triggered when Ark Room progress reaches ${arkMatch[1]}%.`
            };
        }
    }

    return null;
}

function getSpawnEvents(rows, cycle, map) {
    const layerValuesByCycle = new Map();
    const waveRowsById = new Map();

    for (const row of rows) {
        const tableIndex = Number(row[0]);
        if (tableIndex >= 600 && tableIndex <= 699) {
            const rawLayerValues = (row[2] || "").trim();
            layerValuesByCycle.set(
                Number(row[1]),
                rawLayerValues ? rawLayerValues.split(/\s+/).map(Number) : []
            );
        } else if (tableIndex >= 3000 && tableIndex <= 3099) {
            const id = row[1];
            if (!waveRowsById.has(id)) waveRowsById.set(id, []);
            waveRowsById.get(id).push(row);
        }
    }

    const events = rows.flatMap(row => {
        const tableIndex = Number(row[0]);
        if (tableIndex < 2000 || tableIndex > 2099) return [];

        const eventCycle = Number(row[1]);
        const activationNotify = row[2] || "";
        const description = getSpawnEventDescription(map, cycle, eventCycle, activationNotify);
        if (!description) return [];

        let event;
        const waveSets = (row[3] || "").trim().split(/[,\s]+/).filter(Boolean)
            .map(id => ({ id, waves: waveRowsById.get(id) || [] }));

        if (description.kind === "layer") {
            const layerMatch = activationNotify.match(/reached_layer_(\d+)/);
            const layerNumber = layerMatch ? Number(layerMatch[1]) : -1;
            const layerCycle = eventCycle || cycle;
            const layerValues = layerValuesByCycle.get(layerCycle) || [];
            const layerDepthIndex = layerValues.length - 1 - layerNumber;
            const drillDepthRemaining = layerNumber > 0 &&
                layerDepthIndex >= 0 &&
                layerDepthIndex < layerValues.length - 1
                ? layerValues[layerDepthIndex]
                : null;
            const totalDrillDepth = layerValues.length
                ? layerValues[layerValues.length - 1]
                : null;
            const elapsedDrillTime = Number.isFinite(drillDepthRemaining) &&
                Number.isFinite(totalDrillDepth)
                ? totalDrillDepth - drillDepthRemaining
                : null;
            event = {
                activationNotify,
                ...description,
                layerNumber: layerMatch ? layerNumber : null,
                drillDepthRemaining,
                elapsedDrillTime,
                timeLimit: row[4] || "",
                waveSets
            };
        } else {
            event = {
                activationNotify,
                ...description,
                timeLimit: row[4] || "",
                waveSets
            };
        }

        return [event];
    });

    const orderedLayerEvents = events
        .filter(event => event.kind === "layer")
        .sort((left, right) => {
            const leftTime = Number.isFinite(left.elapsedDrillTime)
                ? left.elapsedDrillTime
                : Infinity;
            const rightTime = Number.isFinite(right.elapsedDrillTime)
                ? right.elapsedDrillTime
                : Infinity;
            return leftTime - rightTime;
        });
    let nextLayerEvent = 0;
    return events.map(event => event.kind === "layer"
        ? orderedLayerEvents[nextLayerEvent++]
        : event);
}

function formatSpawnEventTrigger(event) {
    if (event.kind === "layer" && Number.isFinite(event.elapsedDrillTime) &&
        Number.isFinite(event.drillDepthRemaining)) {
        return `Drill layer ${event.layerNumber}: ${event.elapsedDrillTime}s into drill ` +
            `(${event.drillDepthRemaining}s remaining)`;
    }

    if (event.kind === "layer") {
        return `Drill layer ${event.layerNumber || event.activationNotify}: ` +
            "not reached by this drill schedule";
    }

    return `${event.label}: ${event.description}`;
}

function formatSpawnEventLines(event, multiplier) {
    const timeLimit = event.timeLimit.trim()
        ? `Time limit: ${event.timeLimit}s`
        : "Time limit: not configured";
    const lines = [timeLimit];

    event.waveSets.forEach(({ waves }, setIndex) => {
        const alternativeLabel = event.waveSets.length > 1
            ? `Alternative set ${setIndex + 1}, `
            : "";
        if (waves.length === 0) {
            lines.push(`${alternativeLabel}wave data unavailable`);
            return;
        }

        waves.forEach((wave, index) => {
            const delay = (wave[3] || "").trim() || "0";
            const blocking = wave[2] === "yes" ? "blocking" : "non-blocking";
            const counts = formatAlienSpawnCounts(wave, multiplier, 4);
            lines.push(`${alternativeLabel}Wave ${index + 1} (delay ${delay}s, ${blocking}): ${counts}`);
        });
    });

    if (event.waveSets.length === 0) lines.push("No waves configured");
    return lines;
}

function renderSpawnTable(rows, cycle, multiplier) {
    const container = document.getElementById("spawn-output");
    container.innerHTML = "";

    const cycleRows = rows
        .filter(row => isCycleTableIndex(Number(row[0])) && Number(row[1]) === cycle)
        .sort((left, right) => Number(left[3]) - Number(right[3]));
    const map = document.getElementById("map").value;
    const spawnEvents = getSpawnEvents(rows, cycle, map);
    if (cycleRows.length === 0 && spawnEvents.length === 0) {
        container.textContent = `No spawn rows were found for cycle ${cycle}.`;
        return;
    }

    const table = document.createElement("table");
    const header = table.insertRow();
    const columns = [
        {
            title: "Intensity threshold",
            description: "The game uses this threshold to decide when this intensity becomes active during a cycle. It is mostly equal to the elapsed time of the current cycle but can be paused by spawn events and container spawns."
        },
        {
            title: "Alien spawn counts (scaled)",
            description: "The game sets the minimum and maximum spawn amount, then applies a player count multiplier. Each alien type can have its own maximum count allowed active. Spawn events show linked wave data and delay/blocking details. The global alien cap can further limit spawns."
        },
        {
            title: "Respawn threshold (scaled)",
            description: "The game waits until the active alien count falls to or below this value before respawning starts."
        },
        {
            title: "Respawn delay (scaled seconds)",
            description: "Once the respawn threshold is reached, the game waits this many seconds."
        }
    ].forEach((column, index) => {
        const cell = document.createElement("th");
        cell.scope = "col";
        const heading = document.createElement("span");
        heading.textContent = column.title;
        cell.appendChild(heading);

        const infoBox = document.createElement("span");
        infoBox.className = "info-box";
        const infoButton = document.createElement("button");
        infoButton.className = "info-button";
        infoButton.type = "button";
        infoButton.textContent = "i";
        infoButton.setAttribute("aria-label", `About ${column.title}`);
        const tooltip = document.createElement("span");
        tooltip.className = "info-tooltip";
        tooltip.id = `spawn-column-info-${index}`;
        tooltip.setAttribute("role", "tooltip");
        tooltip.textContent = column.description;
        infoButton.setAttribute("aria-describedby", tooltip.id);
        infoBox.append(infoButton, tooltip);
        cell.appendChild(infoBox);
        header.appendChild(cell);
    });

    for (const row of cycleRows) {
        const tableRow = table.insertRow();
        tableRow.insertCell().textContent = row[3] || "n/a";
        tableRow.insertCell().textContent = formatAlienSpawnCounts(row, multiplier);
        tableRow.insertCell().textContent = formatRespawnThreshold(row[4], multiplier);
        tableRow.insertCell().textContent = formatRespawnDelay(row[5], multiplier);
    }

    if (spawnEvents.length > 0) {
        const sectionRow = table.insertRow();
        const sectionHeading = document.createElement("th");
        sectionHeading.scope = "rowgroup";
        sectionHeading.colSpan = 4;
        sectionHeading.textContent = "Spawn events (trigger details)";
        sectionRow.appendChild(sectionHeading);

        for (const event of spawnEvents) {
            const tableRow = table.insertRow();
            tableRow.insertCell().textContent = formatSpawnEventTrigger(event);
            const eventCell = tableRow.insertCell();
            for (const line of formatSpawnEventLines(event, multiplier)) {
                const lineElement = document.createElement("div");
                lineElement.textContent = line;
                eventCell.appendChild(lineElement);
            }
            tableRow.insertCell().textContent = "n/a";
            tableRow.insertCell().textContent = "n/a";
        }
    }

    container.appendChild(table);
}

function getMaydayUgvRoute(cycle) {
    const label = maydayUgvCycleLabels[cycle];

    return label && maydayUgvCycles.has(cycle)
        ? { cycle: 23, label }
        : { cycle, label: "" };
}

function updateMaydayUgvCheckbox() {
    const map = document.getElementById("map").value;
    const difficulty = document.getElementById("spawn-difficulty").value;
    const cycle = Number(document.getElementById("spawn-cycle").value);
    const label = maydayUgvCycleLabels[cycle];
    const checkboxContainer = document.getElementById("mayday-ugv-option");

    checkboxContainer.hidden = map !== "mayday" || difficulty === "chaos" || !label;
    if (!checkboxContainer.hidden) {
        document.getElementById("mayday-ugv-checkbox").checked = maydayUgvCycles.has(cycle);
    }
}

async function refreshSpawnView() {
    if (activeView !== "spawn") return;

    const requestId = ++spawnTableRequestId;
    const container = document.getElementById("spawn-output");
    const note = document.getElementById("spawn-source-note");
    const map = document.getElementById("map").value;
    const difficulty = document.getElementById("spawn-difficulty").value;
    const playerSelection = document.getElementById("spawn-players").value;
    const filename = getSpawnTableFilename(map, difficulty, playerSelection);
    const isCurrentSelection = () =>
        requestId === spawnTableRequestId &&
        map === document.getElementById("map").value &&
        difficulty === document.getElementById("spawn-difficulty").value &&
        playerSelection === document.getElementById("spawn-players").value;

    updateMaydayUgvCheckbox();
    if (!filename) {
        document.getElementById("spawn-cycle").innerHTML = "";
        document.getElementById("spawn-cycle").disabled = true;
        note.textContent = "No spawn table is configured for this selection.";
        container.textContent = "";
        return;
    }

    const countSettings = getSpawnCountSettings(map, difficulty, playerSelection);
    const uhcNote = playerSelection === "uhc"
        ? "UHC uses the Co-op table selection with 1-player scaling. "
        : "";
    note.textContent = `${uhcNote}Spawn multiplier ${countSettings.multiplier.toFixed(2)} (base ${countSettings.baseMultiplier.toFixed(2)} + ${countSettings.additionalMultiplier.toFixed(2)} per extra player); max active aliens ${countSettings.maxActiveAliens}.`;
    container.textContent = "Loading spawn table...";

    try {
        const rows = await loadSpawnTable(filename);
        if (!isCurrentSelection()) return;

        populateSpawnCycles(rows, difficulty === "chaos");
        updateMaydayUgvCheckbox();
        const selectedCycle = Number(document.getElementById("spawn-cycle").value);
        updateMapImage(selectedCycle);
        let tableCycle = selectedCycle;
        if (map === "exodus" && difficulty !== "chaos" && selectedCycle >= 6 && selectedCycle <= 11) {
            const generatorNumber = selectedCycle - 5;
            const assignment = getExodusAssignments()[selectedCycle - 6];
            if (!assignment) {
                note.textContent += ` Select Generator ${generatorNumber} in the order tracker to view its spawn table.`;
                container.textContent = `Choose the conduit for Generator ${generatorNumber} above to see its spawn table.`;
                return;
            }

            tableCycle = assignment.cycle;
            note.textContent += ` Showing Generator ${generatorNumber} (${assignment.label}; CSV cycle ${tableCycle}).`;
        }
        const ugvRoute = map === "mayday" && difficulty !== "chaos"
            ? getMaydayUgvRoute(tableCycle)
            : { cycle: tableCycle, label: "" };
        if (ugvRoute.label) {
            note.textContent += ` Showing UGV Hive spawns for ${ugvRoute.label}.`;
        }
        renderSpawnTable(rows, ugvRoute.cycle, countSettings.multiplier);
    } catch (error) {
        if (!isCurrentSelection()) return;

        console.error("Failed to load spawn table:", error);
        container.textContent = `Spawn table unavailable: ${error.message}`;
    }
}

function setView(view) {
    activeView = view;
    const isSpawnView = view === "spawn";
    updateExodusTrackerVisibility();
    document.getElementById("challenge-view-button").setAttribute("aria-pressed", String(!isSpawnView));
    document.getElementById("spawn-view-button").setAttribute("aria-pressed", String(isSpawnView));
    document.querySelectorAll(".challenge-only").forEach(section => {
        section.hidden = isSpawnView;
    });
    document.getElementById("spawn-only-controls").hidden = !isSpawnView;
    document.getElementById("spawn-view").hidden = !isSpawnView;

    if (isSpawnView) {
        const cycleSelect = document.getElementById("spawn-cycle");
        cycleSelect.innerHTML = "";
        cycleSelect.disabled = true;
        spawnTableRequestId++;
        const map = document.getElementById("map").value;
        const mapDataPromise = mapData && mapData.map === map ? Promise.resolve() : loadMapData(map);
        mapDataPromise.then(refreshSpawnView).catch(error => {
            if (map !== document.getElementById("map").value) return;

            console.error("Failed to load map data:", error);
            document.getElementById("spawn-output").textContent = `Spawn table unavailable: ${error.message}`;
        });
    } else {
        updateMapImage(Number(document.getElementById("cycle").value));
    }
}

function populateCycles() {
    const cycleSelect = document.getElementById("cycle");
    cycleSelect.innerHTML = "";

    const { min, max } = mapData.cycle_ranges;
    const names = mapData.cycle_names;

    for (let i = min; i <= max; i++) {
        if (!names || !names[i]) {
            throw new Error(`Missing cycle name for cycle ${i}`); 
        }
        const opt = document.createElement("option");
        opt.value = i;           
        opt.textContent = names[i]; 
        cycleSelect.appendChild(opt);
    }

    renderExodusTracker();
    updateCycleLabels();
    updateMapImage(Number(cycleSelect.value));
}

function renderExodusTracker() {
    const tracker = document.getElementById("exodus-tracker");
    const container = document.getElementById("conduit-order");
    const isExodus = mapData?.map === "exodus";
    updateExodusTrackerVisibility();
    container.innerHTML = "";

    if (!isExodus) return;

    for (let slot = 0; slot < 6; slot++) {
        const label = document.createElement("label");
        label.textContent = `Generator ${slot + 1}: `;

        const select = document.createElement("select");
        select.dataset.slot = slot;

        const emptyOption = document.createElement("option");
        emptyOption.value = "";
        emptyOption.textContent = "Select generator";
        select.appendChild(emptyOption);

        for (const conduit of exodusConduits) {
            const option = document.createElement("option");
            option.value = conduit.value;
            option.textContent = conduit.label;
            select.appendChild(option);
        }

        select.value = exodusConduitOrder[slot] || "";
        select.addEventListener("change", () => {
            exodusConduitOrder[slot] = select.value;
            localStorage.setItem("exodusConduitOrder", JSON.stringify(exodusConduitOrder));
            updateConduitOptions();
            updateCycleLabels();
            if (activeView === "spawn") refreshSpawnView();
        });

        label.appendChild(select);
        container.appendChild(label);
    }

    updateConduitOptions();
}

function updateExodusTrackerVisibility() {
    const tracker = document.getElementById("exodus-tracker");
    const isExodus = document.getElementById("map").value === "exodus";
    const isChaosSpawn = activeView === "spawn" &&
        document.getElementById("spawn-difficulty").value === "chaos";
    tracker.hidden = !isExodus || isChaosSpawn;
}

function updateConduitOptions() {
    const selects = document.querySelectorAll("#conduit-order select");
    selects.forEach(select => {
        const selectedElsewhere = new Set(
            exodusConduitOrder.filter((value, slot) => value && slot !== Number(select.dataset.slot))
        );
        for (const option of select.options) {
            option.disabled = selectedElsewhere.has(option.value);
        }
    });
}

function getExodusAssignments() {
    const assignments = [];
    const areaOccurrences = [0, 0, 0];

    for (let slot = 0; slot < 6; slot++) {
        const conduit = exodusConduits.find(item => item.value === exodusConduitOrder[slot]);
        if (!conduit) {
            assignments.push(null);
            continue;
        }

        const occurrence = areaOccurrences[conduit.area]++;
        const cycle = 6 + Math.floor(slot / 2) * 6 + conduit.area * 2 + occurrence;
        assignments.push({ cycle, hive: conduit.value, label: conduit.label });
    }

    return assignments;
}

function updateCycleLabels() {
    if (mapData?.map !== "exodus") return;

    const assignments = getExodusAssignments();
    const cycleSelect = document.getElementById("cycle");
    for (const option of cycleSelect.options) {
        const slot = Number(option.value) - 6;
        if (slot < 0 || slot >= 6) continue;

        const assignment = assignments[slot];
        const generator = mapData.cycle_names[option.value];
        option.textContent = assignment
            ? `${generator}`
            : generator;
    }
}

function getChallengesByHive(challenges, cycle, playerCount, cycleHives) {
    const result = {};

    const assignments = mapData.map === "exodus" ? getExodusAssignments() : null;
    const assignment = assignments?.[cycle - 6];
    if (mapData.map === "exodus" && cycle >= 6 && cycle <= 11 && !assignment) return result;

    const realCycles = assignment
        ? [assignment.cycle]
        : (mapData.ui_cycles?.[cycle] ?? [cycle]);
    
    const allowedHives = new Set();
    for (const rc of realCycles) {
        const hives = cycleHives[rc] || [];
        hives.forEach(h => allowedHives.add(h));
    }

    for (const c of challenges) {
        if (playerCount === 1 && !c.allowedinsolo) continue; 
        
        if (!realCycles.some(rc => c.allowed_cycles.includes(rc))) continue;       

        for (const hive of c.allowed_hives) {
            if (!allowedHives.has(hive)) continue;      

            if (!result[hive]) result[hive] = [];
            if (!usedChallenges.includes(c.ref)) {          
                result[hive].push(c.ref);
            }
        }
    }

    return result;
}

function renderTable(challengesByHive) {
    const container = document.getElementById("output");
    container.innerHTML = "";

    const table = document.createElement("table");
    table.border = 1;

    const header = table.insertRow();
    header.insertCell().textContent = "Hive";
    header.insertCell().textContent = "Challenges";

    for (const [hive, chList] of Object.entries(challengesByHive)) {
        const row = table.insertRow();
        row.insertCell().textContent = hive;

        const cell = row.insertCell();
        chList.forEach((ch, index) => {
            const span = document.createElement("span");
            span.textContent = ch;
            span.style.cursor = "pointer";
            span.style.display = "inline";
            span.addEventListener("click", () => markUsed(ch));
            cell.appendChild(span);

            if (index < chList.length - 1) {
                cell.appendChild(document.createTextNode(" | "));
            }
        });
    }

    container.appendChild(table);
}

function saveUsedChallenges() {
    localStorage.setItem("usedChallenges", JSON.stringify(usedChallenges));
}

function markUsed(challengeRef) {
    if (!usedChallenges.includes(challengeRef)) {
        usedChallenges.push(challengeRef);
        saveUsedChallenges();
        renderUsedList();
    }
}

function renderUsedList() {
    const container = document.getElementById("used-list");
    container.innerHTML = usedChallenges.join(", ") || "None";
}

document.getElementById("clear-used").addEventListener("click", () => {
    usedChallenges = [];
    saveUsedChallenges();
    renderUsedList();
});

document.getElementById("challenge-view-button").addEventListener("click", () => setView("challenge"));
document.getElementById("spawn-view-button").addEventListener("click", () => setView("spawn"));
document.getElementById("cycle").addEventListener("change", event => {
    if (activeView === "challenge") updateMapImage(Number(event.target.value));
});
document.getElementById("spawn-cycle").addEventListener("change", event => {
    updateMapImage(Number(event.target.value));
    updateMaydayUgvCheckbox();
    refreshSpawnView();
});
document.getElementById("spawn-difficulty").addEventListener("change", () => {
    updateExodusTrackerVisibility();
    refreshSpawnView();
});
document.getElementById("spawn-players").addEventListener("change", refreshSpawnView);
document.getElementById("mayday-ugv-checkbox").addEventListener("change", event => {
    const cycle = Number(document.getElementById("spawn-cycle").value);
    if (event.target.checked) {
        maydayUgvCycles.add(cycle);
    } else {
        maydayUgvCycles.delete(cycle);
    }
    refreshSpawnView();
});

renderUsedList();

function getMapImage(cycle) {
    if (activeView === "spawn" && document.getElementById("spawn-difficulty").value === "chaos") {
        const chaosImages = {
            point_of_contact: "images/POC3.png",
            nightfall: "images/NF2.png",
            mayday: "images/Mayday2.png",
            awakening: "images/Awakening3.png",
            exodus: "images/Exodus_chaos.png"
        };
        return chaosImages[document.getElementById("map").value] || "";
    }

    if (!mapData || !mapData.images) return "";

    const entry = mapData.images.find(img => cycle >= img.min && cycle <= img.max);
    return entry ? entry.file : mapData.images.length === 1 ? mapData.images[0].file : "";
}

function updateMapImage(cycle) {
    const img = document.getElementById("map-image");
    const src = getMapImage(cycle);

    if (src) {
        img.src = src;
        img.style.display = "block";
    } else {
        img.style.display = "none";
    }
}

document.getElementById("map").addEventListener("change", () => {
    const map = document.getElementById("map").value;
    spawnTableRequestId++;
    const spawnCycleSelect = document.getElementById("spawn-cycle");
    spawnCycleSelect.innerHTML = "";
    spawnCycleSelect.disabled = true;
    document.getElementById("spawn-output").textContent = "";
    if (activeView === "spawn") {
        document.getElementById("spawn-source-note").textContent = "Loading spawn table...";
    }

    loadMapData(map)
        .then(() => {
            if (activeView === "spawn") return refreshSpawnView();
        })
        .catch(err => {
            if (map !== document.getElementById("map").value) return;

            console.error("Error loading map:", err);
            if (activeView === "spawn") {
                document.getElementById("spawn-output").textContent = `Map data unavailable: ${err.message}`;
            }
        });
});

document.getElementById("run").addEventListener("click", () => {
    const map = document.getElementById("map").value;
    const difficulty = document.getElementById("difficulty").value;
    const cycle = Number(document.getElementById("cycle").value);
    const playerCount = Number(document.getElementById("players").value);

    const mapDataPromise = mapData && mapData.map === map ? Promise.resolve() : loadMapData(map);

    mapDataPromise.then(() => {
        return loadChallenges(map, difficulty);
    }).then(() => {
        const cycleHives = { ...mapData.cycle_hives };
        if (mapData.map === "exodus") {
            for (const assignment of getExodusAssignments()) {
                if (assignment) cycleHives[assignment.cycle] = [assignment.hive];
            }
        }

        const grouped = getChallengesByHive(
            challenges,
            cycle,
            playerCount,
            cycleHives
        );
        renderTable(grouped);
        updateMapImage(cycle);
    }).catch(err => {
        console.error("Error loading map or challenges:", err);
    });
});
