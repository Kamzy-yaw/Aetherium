"use strict";

// ==========================================
// AETHERIUM - DYNAMIC NIGHT HOLO LIGHTING
// Shared lighting for T1-T5 cosmetics.
// Palette: Aetherium Peach Orange (#FFA665)
// ==========================================

const AETHERIUM_HOLO_LIGHT = Color.valueOf("ffa665");

// Light intensity and radius are deliberately tiered.
// Drawf.light emits actual world light when Mindustry lighting is enabled.
const AETHERIUM_NIGHT_LIGHT_TIERS = {
    1: { radius: Vars.tilesize * 8, opacity: 0.42 },
    2: { radius: Vars.tilesize * 16, opacity: 0.55 },
    3: { radius: Vars.tilesize * 24, opacity: 0.68 },
    4: { radius: Vars.tilesize * 32, opacity: 0.82 },
    5: { radius: Vars.tilesize * 40, opacity: 0.86 }
};

function aetheriumIsNightLighting() {
    try {
        return Vars.state != null &&
            Vars.state.rules != null &&
            Vars.state.rules.lighting === true;
    } catch (error) {
        return false;
    }
}

function aetheriumDrawNightGlow(x, y, tier, visualAlpha) {
    if (Vars.headless || !aetheriumIsNightLighting()) return;

    const config = AETHERIUM_NIGHT_LIGHT_TIERS[tier];
    if (config == null) return;

    const alpha = visualAlpha === undefined ? 1 : Mathf.clamp(visualAlpha);
    if (alpha <= 0.001) return;

    // Gentle breathing keeps the light alive without causing distracting flicker.
    const pulse = 0.94 + 0.06 * Mathf.sin(Time.time * 0.045 + tier * 0.7);
    const opacity = config.opacity * alpha * pulse;

    try {
        Drawf.light(
            x,
            y,
            config.radius,
            AETHERIUM_HOLO_LIGHT,
            opacity
        );
    } catch (error) {
        // Keep cosmetic rendering safe if a game build lacks the light overload.
    }
}

print("[AETHERIUM] Dynamic Night Holo Lighting loaded | #FFA665");
