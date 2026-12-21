import { appState, updateMapImage } from "./shared.js";

let challenges = [];
let usedChallenges = JSON.parse(localStorage.getItem("usedChallenges") || "[]");
const challengeCache = new Map();
let challengeRequestId = 0;
let loadMapDataFn;
let onOrderChange;

const exodusConduits = [
    { value: "conduit_gas_station_1", label: "Gas Station 1", area: 0 },
    { value: "conduit_gas_station_2", label: "Gas Station 2", area: 0 },
    { value: "conduit_parking_1", label: "Parking 1", area: 1 },
    { value: "conduit_parking_2", label: "Parking 2", area: 1 },
    { value: "conduit_rooftop_1", label: "Rooftop 1", area: 2 },
    { value: "conduit_rooftop_2", label: "Rooftop 2", area: 2 }
];

const weaponChallengeRefs = new Set([
    "ar_only",
    "smg_only",
    "lmgs_only",
    "shotguns_only",
    "2_weapons_only",
    "semi_autos_only",
    "new_weapon",
    "snipers_only"
]);

function loadChallenges(map, difficulty) {
    const path = `challenges/${map}_${difficulty}.json`;
    if (challengeCache.has(path)) return challengeCache.get(path);

    const request = fetch(path)
        .then(response => {
            if (!response.ok) throw new Error(`Could not load challenges (HTTP ${response.status}).`);
            return response.json();
        })
        .then(data => data.challenges);
    challengeCache.set(path, request);
    request.catch(() => challengeCache.delete(path));
    return request;
}

export async function refreshChallengeView() {
    if (appState.activeView !== "challenge") return;

    const requestId = ++challengeRequestId;
    const map = document.getElementById("map").value;
    const difficulty = document.getElementById("difficulty").value;
    const playerCount = Number(document.getElementById("players").value);
    const output = document.getElementById("output");
    document.getElementById("remove-weapon-challenges-option").hidden = playerCount !== 2;
    const isCurrentSelection = () =>
        requestId === challengeRequestId &&
        appState.activeView === "challenge" &&
        map === document.getElementById("map").value &&
        difficulty === document.getElementById("difficulty").value &&
        playerCount === Number(document.getElementById("players").value);

    output.textContent = "Loading challenges...";
    try {
        if (appState.mapData?.map !== map) await loadMapDataFn(map);
        if (!isCurrentSelection()) return;

        const cycle = Number(document.getElementById("cycle").value);
        if (!Number.isFinite(cycle)) {
            output.textContent = "No challenge cycle is available for this map.";
            return;
        }

        const challengeList = await loadChallenges(map, difficulty);
        if (!isCurrentSelection()) return;

        challenges = challengeList;
        const cycleHives = { ...appState.mapData.cycle_hives };
        if (appState.mapData.map === "exodus") {
            for (const assignment of getExodusAssignments()) {
                if (assignment) cycleHives[assignment.cycle] = [assignment.hive];
            }
        }

        renderTable(getChallengesByHive(
            challenges,
            cycle,
            playerCount,
            cycleHives,
            document.getElementById("remove-weapon-challenges").checked
        ));
        updateMapImage(cycle);
    } catch (error) {
        if (!isCurrentSelection()) return;

        console.error("Error loading map or challenges:", error);
        output.textContent = `Challenges unavailable: ${error.message}`;
    }
}

export function populateCycles() {
    const cycleSelect = document.getElementById("cycle");
    cycleSelect.innerHTML = "";

    const { min, max } = appState.mapData.cycle_ranges;
    const names = appState.mapData.cycle_names;

    for (let i = min; i <= max; i++) {
        if (appState.mapData.map === "point_of_contact" && (i === 5 || i === 9)) continue;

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
    const isExodus = appState.mapData?.map === "exodus";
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

        select.value = appState.exodusConduitOrder[slot] || "";
        select.addEventListener("change", () => {
            appState.exodusConduitOrder[slot] = select.value;
            localStorage.setItem("exodusConduitOrder", JSON.stringify(appState.exodusConduitOrder));
            updateConduitOptions();
            updateCycleLabels();
            onOrderChange();
        });

        label.appendChild(select);
        container.appendChild(label);
    }

    updateConduitOptions();
}

export function updateExodusTrackerVisibility() {
    const tracker = document.getElementById("exodus-tracker");
    const isExodus = document.getElementById("map").value === "exodus";
    const isChaosSpawn = appState.activeView === "spawn" &&
        document.getElementById("spawn-difficulty").value === "chaos";
    tracker.hidden = !isExodus || isChaosSpawn;
}

function updateConduitOptions() {
    const selects = document.querySelectorAll("#conduit-order select");
    selects.forEach(select => {
        const selectedElsewhere = new Set(
            appState.exodusConduitOrder.filter((value, slot) => value && slot !== Number(select.dataset.slot))
        );
        for (const option of select.options) {
            option.disabled = selectedElsewhere.has(option.value);
        }
    });
}

export function getExodusAssignments() {
    const assignments = [];
    const areaOccurrences = [0, 0, 0];

    for (let slot = 0; slot < 6; slot++) {
        const conduit = exodusConduits.find(item => item.value === appState.exodusConduitOrder[slot]);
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
    if (appState.mapData?.map !== "exodus") return;

    const assignments = getExodusAssignments();
    const cycleSelect = document.getElementById("cycle");
    for (const option of cycleSelect.options) {
        const slot = Number(option.value) - 6;
        if (slot < 0 || slot >= 6) continue;

        const assignment = assignments[slot];
        const generator = appState.mapData.cycle_names[option.value];
        option.textContent = assignment
            ? `${generator}`
            : generator;
    }
}

function getChallengesByHive(challenges, cycle, playerCount, cycleHives, removeWeaponChallenges) {
    const result = {};

    const assignments = appState.mapData.map === "exodus" ? getExodusAssignments() : null;
    const assignment = assignments?.[cycle - 6];
    if (appState.mapData.map === "exodus" && cycle >= 6 && cycle <= 11 && !assignment) return result;

    const realCycles = assignment
        ? [assignment.cycle]
        : (appState.mapData.ui_cycles?.[cycle] ?? [cycle]);
    
    const allowedHives = new Set();
    for (const rc of realCycles) {
        const hives = cycleHives[rc] || [];
        hives.forEach(h => allowedHives.add(h));
    }

    for (const c of challenges) {
        if (playerCount === 1 && !c.allowedinsolo) continue; 
        if (removeWeaponChallenges && playerCount > 1 && weaponChallengeRefs.has(c.ref)) continue;
        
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

    const hiveEntries = Object.entries(challengesByHive);
    const commonChallenges = hiveEntries.length > 0
        ? hiveEntries[0][1].filter(challenge =>
            hiveEntries.every(([, challenges]) => challenges.includes(challenge))
        )
        : [];
    const commonChallengeSet = new Set(commonChallenges);

    const appendChallengeList = (container, challenges) => {
        challenges.forEach((ch, index) => {
            const span = document.createElement("span");
            span.textContent = ch;
            span.style.cursor = "pointer";
            span.style.display = "inline";
            span.addEventListener("click", () => markUsed(ch));
            container.appendChild(span);

            if (index < challenges.length - 1) {
                container.appendChild(document.createTextNode(" | "));
            }
        });
    };

    const poolHeading = document.createElement("h3");
    poolHeading.textContent = "Main Challenge Pool";
    container.appendChild(poolHeading);

    const poolTable = document.createElement("table");
    poolTable.border = 1;
    const poolHeader = poolTable.insertRow();
    poolHeader.insertCell().textContent = "Challenges";
    const poolRow = poolTable.insertRow();
    const poolContainer = poolRow.insertCell();
    if (commonChallenges.length > 0) {
        appendChallengeList(poolContainer, commonChallenges);
    } else {
        poolContainer.textContent = "No challenges are shared by every hive.";
    }
    container.appendChild(poolTable);

    const hiveSpecificEntries = hiveEntries
        .map(([hive, challenges]) => ({
            hive,
            challenges: challenges.filter(challenge => !commonChallengeSet.has(challenge))
        }))
        .filter(entry => entry.challenges.length > 0);

    if (hiveSpecificEntries.length === 0) return;

    const hiveHeading = document.createElement("h3");
    hiveHeading.textContent = "Hive-Specific Challenges";
    container.appendChild(hiveHeading);

    const table = document.createElement("table");
    table.border = 1;
    const header = table.insertRow();
    header.insertCell().textContent = "Hive";
    header.insertCell().textContent = "Challenges";

    for (const { hive, challenges } of hiveSpecificEntries) {
        const row = table.insertRow();
        row.insertCell().textContent = hive;
        const cell = row.insertCell();
        appendChallengeList(cell, challenges);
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
        refreshChallengeView();
    }
}

function renderUsedList() {
    const container = document.getElementById("used-list");
    container.innerHTML = usedChallenges.join(", ") || "None";
}

export function initializeChallenges(options) {
    loadMapDataFn = options.loadMapData;
    onOrderChange = options.onOrderChange;
    renderUsedList();
    document.getElementById("clear-used").addEventListener("click", () => {
        usedChallenges = [];
        saveUsedChallenges();
        renderUsedList();
        refreshChallengeView();
    });
    document.getElementById("cycle").addEventListener("change", event => {
        if (appState.activeView === "challenge") {
            updateMapImage(Number(event.target.value));
            refreshChallengeView();
        }
    });
    document.getElementById("difficulty").addEventListener("change", refreshChallengeView);
    document.getElementById("players").addEventListener("change", refreshChallengeView);
    document.getElementById("remove-weapon-challenges").addEventListener("change", refreshChallengeView);
}
