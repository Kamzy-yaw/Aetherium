
"use strict";

print("[AETHERIUM] Initializing...");

// Night controller loads first; tier scripts read its shared settings.
require("cosmetics/night-cycle");

// Flare T1
require("cosmetics/flare-t1");

print("[AETHERIUM] Flare T1 cosmetic loaded!");

// Horizon T2
require("cosmetics/horizon-t2");

print ("[AETHERIUM] Horizon T2 cosmetic loaded!");

// Zenith T3

require("cosmetics/zenith-t3");

print ("[AETHERIUM] Zenith T3 cosmetic loaded!")

// Antumbra T4
require("cosmetics/antumbra-t4");

print("[AETHERIUM] Antumbra T4 cosmetic loaded!");

// Eclipse T5
try {
    require("cosmetics/eclipse_t5");
    print("[AETHERIUM] Eclipse T5 cosmetic loaded!");
} catch (error) {
    print("[AETHERIUM] Eclipse T5 failed to load: " + error);
}

