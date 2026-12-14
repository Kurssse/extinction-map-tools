export const appState = {
    mapData: null,
    activeView: "challenge",
    exodusConduitOrder: JSON.parse(localStorage.getItem("exodusConduitOrder") || "[]")
};

export function getMapImage(cycle) {
    if (appState.activeView === "spawn" && document.getElementById("spawn-difficulty").value === "chaos") {
        const chaosImages = {
            point_of_contact: "images/POC3.png",
            nightfall: "images/NF2.png",
            mayday: "images/Mayday2.png",
            awakening: "images/Awakening3.png",
            exodus: "images/Exodus_chaos.png"
        };
        return chaosImages[document.getElementById("map").value] || "";
    }

    if (!appState.mapData || !appState.mapData.images) return "";

    const entry = appState.mapData.images.find(img => cycle >= img.min && cycle <= img.max);
    return entry ? entry.file : appState.mapData.images.length === 1 ? appState.mapData.images[0].file : "";
}

export function updateMapImage(cycle) {
    const img = document.getElementById("map-image");
    const src = getMapImage(cycle);

    if (src) {
        img.src = src;
        img.style.display = "block";
    } else {
        img.style.display = "none";
    }
}
