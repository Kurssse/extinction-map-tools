import { appState } from "./shared.js";
import { initializeChallenges, populateCycles, refreshChallengeView, updateExodusTrackerVisibility } from "./challenges.js";
import { initializeSpawnTables, invalidateSpawnView, refreshSpawnView } from "./spawn-tables.js?v=5";

async function loadMapData(map) {
    const response = await fetch(`maps/${map}.json`);
    if (!response.ok) throw new Error(`Could not load map data (HTTP ${response.status}).`);
    const data = await response.json();
    if (document.getElementById("map").value !== map) return data;

    appState.mapData = data;
    populateCycles();
    return data;
}

function refreshActiveView() {
    if (appState.activeView === "spawn") return refreshSpawnView();
    return refreshChallengeView();
}

function setView(view) {
    appState.activeView = view;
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
        invalidateSpawnView();
        const map = document.getElementById("map").value;
        const mapDataPromise = appState.mapData?.map === map ? Promise.resolve() : loadMapData(map);
        mapDataPromise.then(refreshSpawnView).catch(error => {
            if (map !== document.getElementById("map").value) return;

            console.error("Failed to load map data:", error);
            document.getElementById("spawn-output").textContent = `Spawn table unavailable: ${error.message}`;
        });
    } else {
        refreshChallengeView();
    }
}

document.getElementById("challenge-view-button").addEventListener("click", () => setView("challenge"));
document.getElementById("spawn-view-button").addEventListener("click", () => setView("spawn"));
document.getElementById("map").addEventListener("change", () => {
    const map = document.getElementById("map").value;
    invalidateSpawnView();
    updateExodusTrackerVisibility();
    if (appState.activeView === "challenge") {
        refreshChallengeView();
        return;
    }

    document.getElementById("spawn-source-note").textContent = "Loading spawn table...";
    loadMapData(map).then(refreshSpawnView).catch(error => {
        if (map !== document.getElementById("map").value) return;

        console.error("Error loading map:", error);
        document.getElementById("spawn-output").textContent = `Map data unavailable: ${error.message}`;
    });
});

initializeChallenges({ loadMapData, onOrderChange: refreshActiveView });
initializeSpawnTables({ onDifficultyChange: updateExodusTrackerVisibility });
updateExodusTrackerVisibility();
loadMapData(document.getElementById("map").value)
    .then(refreshChallengeView)
    .catch(error => {
        console.error("Failed to initialize challenge view:", error);
        document.getElementById("output").textContent = `Challenges unavailable: ${error.message}`;
    });
