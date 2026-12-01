"use strict";

// Shared universal controller: health state, flicker, lifecycle, destruction overlay.
const AFX = require("aetherium-fx");

// Aetherium internal day/night cycle. Shared through Core.settings because
// Mindustry require() scripts run in isolated Rhino scopes.
function aetheriumNightCycleFactor() {
    var mode = Core.settings.getString("aetherium-night-mode", "auto");
    if (mode === "night") return 1;
    if (mode === "day") return 0;

    // One full cycle = 8 minutes of in-game time (60 ticks/second).
    var phase = (Time.time % 28800) / 28800;
    var factor = 0;
    if (phase >= 0.45 && phase < 0.55) {
        var dusk = (phase - 0.45) / 0.10;
        factor = dusk * dusk * (3 - 2 * dusk);
    } else if (phase >= 0.55 && phase < 0.95) {
        factor = 1;
    } else if (phase >= 0.95) {
        var dawn = (phase - 0.95) / 0.05;
        factor = 1 - (dawn * dawn * (3 - 2 * dawn));
    }
    return Mathf.clamp(factor);
}

// Module-local night lighting helper. Mindustry require() scripts have isolated scopes.
// Radius is measured in world units: Vars.tilesize converts requested map tiles to world units.
const AETHERIUMFLARENIGHTGLOW_COLOR = Color.valueOf("ffa665");
function aetheriumFlareNightGlow(x, y, visualAlpha, color) {
    if (Vars.headless || Vars.state == null || Vars.state.rules == null) return;
    if (Vars.state.rules.lighting !== true) return;

    const nightFactor = aetheriumNightCycleFactor();
    const alpha = Mathf.clamp(visualAlpha === undefined ? 1 : visualAlpha) * nightFactor;
    if (alpha <= 0.001) return;

    const pulse = 0.97 + 0.03 * Mathf.sin(Time.time * 0.045 + 1 * 0.7);
    try {
        Drawf.light(x, y, Vars.tilesize * 8, color == null ? AETHERIUMFLARENIGHTGLOW_COLOR : color, 0.42 * alpha * pulse);
    } catch (error) {
        // Lighting is optional; never let it interrupt unit rendering.
    }
}

// Backward-compatible name used by older Flare render callbacks.
function aetheriumDrawNightGlow(x, y, visualAlpha, color) {
    aetheriumFlareNightGlow(x, y, visualAlpha, color);
}

// Mindustry's native Bloom capture ends at Layer.effect. Keep the detailed
// artwork at the flying-unit layer, and feed a restrained copy of the luminous
// shapes into the native capture only when the player's Bloom is active.
function aetheriumFlareBloomActive() {
    return !Vars.headless && Vars.renderer != null && Vars.renderer.bloom != null;
}


// ==========================================
// AETHERIUM - FLARE T1 COSMETIC
// Halo, Orbit, Spawn & Death Shatter
// Mindustry v8 / Build 160
// ==========================================

// HALO CONFIG
const HALO_SIZE = 12.5; // Larger ring so it clears the Flare body
const HALO_HEAD_OFFSET = -2.5;

// ARROW CONFIG
const ARROW_SIZE = 5.0; // Larger chevrons; 2.5x the previous render size
const ARROW_RADIUS = 7.0; // Push chevrons outside the unit silhouette

// SPAWN ANIMATION
const SPAWN_DURATION = 60;
const SPAWN_START_SCALE = 0.01;

// HP EFFECTS
const HP_MEDIUM_START = 0.60;
const HP_CRITICAL_START = 0.30;
const HP_MEDIUM_FLICKER_SPEED = 0.28;
const HP_CRITICAL_FLICKER_SPEED = 0.65;
const HP_GLOW_RED = Color.valueOf("ffa665"); // Flare neon orange

// DEATH SHATTER
const HALO_SHARD_COUNT = 24;
const HALO_SHARD_SPEED = 4.5;
const HALO_SHARD_LENGTH = 0.75;
const HALO_SHARD_WIDTH = 0.28;
const HALO_BREAK_DURATION = 38;

// ROTATION
const RING_SPEED = 0.5;
const ARROW_ORBIT_SPEED = RING_SPEED;

// ARROW MOVEMENT
const ARROW_CYCLE = 2.4;
const ARROW_DISTANCE = 0.45; // Keep the larger arrows from collapsing inward

// ==========================================
// VARIABLES
// ==========================================

const flareSpawnTimes = Object.create(null);
const flareVisualStates = Object.create(null); // last drawn frame per unit, for the death

let ringRegion = null;
let northArrow = null;
let eastArrow = null;
let southArrow = null;
let westArrow = null;

// ==========================================
// LOAD SPRITES
// ==========================================

Events.on(ClientLoadEvent, () => {

    ringRegion = Core.atlas.find(
        "aetherium-flare-halo-ring"
    );

    northArrow = Core.atlas.find(
        "aetherium-flare-halo-arrow-north"
    );

    eastArrow = Core.atlas.find(
        "aetherium-flare-halo-arrow-east"
    );

    southArrow = Core.atlas.find(
        "aetherium-flare-halo-arrow-south"
    );

    westArrow = Core.atlas.find(
        "aetherium-flare-halo-arrow-west"
    );

    print("[AETHERIUM] Halo ring: " + ringRegion.found());
    print("[AETHERIUM] North arrow: " + northArrow.found());
    print("[AETHERIUM] East arrow: " + eastArrow.found());
    print("[AETHERIUM] South arrow: " + southArrow.found());
    print("[AETHERIUM] West arrow: " + westArrow.found());

    print("[AETHERIUM] Flare T1 sprites loaded!");
});

// ==========================================
// HALO DEATH SHATTER EFFECT
// ==========================================


// Flare previously shattered instantly. It now follows the shared sequence:
// hold (final overload) -> implosion -> singularity -> the original shard burst.
const FLARE_DEATH_HOLD = 10;
const FLARE_DEATH_COLLAPSE = 18;
const FLARE_DEATH_FLASH = 5;
const FLARE_DEATH_DURATION =
    FLARE_DEATH_HOLD + FLARE_DEATH_COLLAPSE + FLARE_DEATH_FLASH + HALO_BREAK_DURATION;

// Draws the live halo (ring, four arrows, sparks) with adjustable collapse.
// Same geometry as the idle ability draw, so the death starts seamlessly.
function flareDrawBody(
    x, y, animTime, unitRotation, scale, ringScale, arrowScale,
    alpha, tint, glowColor, glowAlpha, glowScale
) {
    if (ringRegion == null || !ringRegion.found()) return;
    const rot = unitRotation + animTime * RING_SPEED;
    const pulse = Mathf.sin(animTime * (Math.PI * 2 / (60 * ARROW_CYCLE))) * ARROW_DISTANCE;
    const dist = (ARROW_RADIUS - pulse) * scale * arrowScale;
    const ringSize = HALO_SIZE * scale * ringScale;
    const arrowSize = ARROW_SIZE * scale * Math.max(0.05, arrowScale);

    const nX = x + Angles.trnsx(rot, 0, dist), nY = y + Angles.trnsy(rot, 0, dist);
    const sX = x + Angles.trnsx(rot, 0, -dist), sY = y + Angles.trnsy(rot, 0, -dist);
    const eX = x + Angles.trnsx(rot, dist, 0), eY = y + Angles.trnsy(rot, dist, 0);
    const wX = x + Angles.trnsx(rot, -dist, 0), wY = y + Angles.trnsy(rot, -dist, 0);

    // Glow underlay.
    Draw.color(glowColor);
    Draw.alpha(glowAlpha * alpha);
    Draw.rect(ringRegion, x, y, ringSize * glowScale, ringSize * glowScale, rot);
    const g = arrowSize * glowScale;
    Draw.rect(northArrow, nX, nY, g, g, rot);
    Draw.rect(southArrow, sX, sY, g, g, rot);
    Draw.rect(eastArrow, eX, eY, g, g, rot);
    Draw.rect(westArrow, wX, wY, g, g, rot);

    // Crisp pass.
    Draw.color(tint);
    Draw.alpha(alpha);
    Draw.rect(ringRegion, x, y, ringSize, ringSize, rot);
    Draw.rect(northArrow, nX, nY, arrowSize, arrowSize, rot);
    Draw.rect(southArrow, sX, sY, arrowSize, arrowSize, rot);
    Draw.rect(eastArrow, eX, eY, arrowSize, arrowSize, rot);
    Draw.rect(westArrow, wX, wY, arrowSize, arrowSize, rot);
}

// One shard as two triangles, without per-frame arrays or closures.
function flareFillShard(cx, cy, tx, ty, rx, ry, halfLength, halfWidth, scale) {
    const l = halfLength * scale, w = halfWidth * scale;
    const p1x = cx + tx * l + rx * w, p1y = cy + ty * l + ry * w;
    const p2x = cx - tx * l + rx * w, p2y = cy - ty * l + ry * w;
    const p3x = cx - tx * l - rx * w, p3y = cy - ty * l - ry * w;
    const p4x = cx + tx * l - rx * w, p4y = cy + ty * l - ry * w;
    Fill.tri(p1x, p1y, p2x, p2y, p3x, p3y);
    Fill.tri(p1x, p1y, p3x, p3y, p4x, p4y);
}

const haloBreakEffect = new Effect(
    FLARE_DEATH_DURATION,
    100,
    e => {
        const elapsed = e.time;
        const data = e.data || {};
        const unitRotation = data.unitRotation !== undefined ? data.unitRotation : e.rotation;
        const timeAtDeath = data.time !== undefined ? data.time : 0;
        const scale = data.spawnScale !== undefined ? data.spawnScale : 1;
        const hpTint = data.hpTint !== undefined ? data.hpTint : Color.white;
        const glowColor = data.glowColor !== undefined ? data.glowColor : HP_GLOW_RED;
        const glowAlpha = data.glowAlpha !== undefined ? data.glowAlpha : 0.18;
        const glowScale = data.glowScale !== undefined ? data.glowScale : 1.08;

        const collapseStart = FLARE_DEATH_HOLD;
        const collapseEnd = collapseStart + FLARE_DEATH_COLLAPSE;
        const flashEnd = collapseEnd + FLARE_DEATH_FLASH;

        const red = Color.valueOf("ff303a");

        Draw.z(AFX.bloomActive()
            ? Layer.effect + 0.01
            : Layer.flyingUnit + 0.02);

        try {
            if (elapsed < collapseEnd) {
                // Hold keeps the live halo; collapse pulls the ring and arrows to the center.
                let p = 0;
                if (elapsed >= collapseStart) {
                    p = Mathf.clamp((elapsed - collapseStart) / FLARE_DEATH_COLLAPSE);
                }
                const ease = p * p * (3 - 2 * p);
                flareDrawBody(
                    e.x, e.y, timeAtDeath + elapsed, unitRotation, scale,
                    1 - ease * 0.92, 1 - ease * 0.97,
                    1 - ease * 0.15, hpTint, glowColor, glowAlpha, glowScale
                );
            } else if (elapsed >= flashEnd) {
                // Original holographic shard burst.
                const progress = Mathf.clamp((elapsed - flashEnd) / HALO_BREAK_DURATION);
                const fade = 1 - progress;

                for (let i = 0; i < HALO_SHARD_COUNT; i++) {
                    const baseAngle = i * (360 / HALO_SHARD_COUNT) + unitRotation;

                    // Individual shard rotation
                    const spinDirection = i % 2 === 0 ? 1 : -1;
                    const angle = baseAngle + spinDirection * progress * 180;
                    const rad = angle * Math.PI / 180;

                    // Radial and tangential directions
                    const rx = Math.cos(rad);
                    const ry = Math.sin(rad);
                    const tx = -ry;
                    const ty = rx;

                    const speed = HALO_SHARD_SPEED + (i % 4) * 0.45;
                    const distance = 4.5 + progress * speed;
                    const cx = e.x + Math.cos(baseAngle * Math.PI / 180) * distance;
                    const cy = e.y + Math.sin(baseAngle * Math.PI / 180) * distance;

                    const halfLength = HALO_SHARD_LENGTH * (1 - progress * 0.3);
                    const halfWidth = HALO_SHARD_WIDTH * fade;

                    // Orange holographic glow
                    Draw.color(red);
                    Draw.alpha(fade * 0.22);
                    flareFillShard(cx, cy, tx, ty, rx, ry, halfLength, halfWidth, 2.0);

                    // Bright shard core
                    Draw.color(i % 4 === 0 ? Color.white : red);
                    Draw.alpha(fade);
                    flareFillShard(cx, cy, tx, ty, rx, ry, halfLength, halfWidth, 1.0);
                }
            }
            // Singularity (flash) is drawn by the shared overlay.
        } finally {
            Draw.reset();
        }
    }
);


// ==========================================
// UNIT DESTROY EVENT
// ==========================================

const FLARE_FX = {
    id: "flare",
    type: UnitTypes.flare,
    glow: HP_GLOW_RED,
    baseTint: Color.white,
    warnTint: Color.valueOf("ffa070"),
    critTint: Color.valueOf("ff3b3b"),
    deathTint: Color.valueOf("ff2a3a"),
    accent: HP_GLOW_RED,
    intensity: 1.00,
    radius: HALO_SIZE * 0.5,
    initialFlashRadius: HALO_SIZE * 0.42,
    maxExplosionRadius: HALO_SIZE * 1.10,
    particleTravel: HALO_SIZE * 0.92,
    sphereRadius: HALO_SIZE * 0.62,
    haloRadius: HALO_SIZE * 1.00,
    shockwaveRadius: HALO_SIZE * 1.00,
    lightRadius: 8 * 8,
    initialFlashDuration: 4,
    timing: {
        hold: FLARE_DEATH_HOLD, collapse: FLARE_DEATH_COLLAPSE,
        flash: FLARE_DEATH_FLASH, burst: HALO_BREAK_DURATION
    },
    rays: 14, sparks: 16, shockwaves: 2,
    deathEffect: haloBreakEffect,
    snapshots: flareVisualStates,
    spawnTimes: flareSpawnTimes,
    rotationOf: snap => snap.unitRotation,
    makeFallback(unit, spawnTime) {
        let spawnScale = 1;
        if (spawnTime !== undefined) {
            const p = Mathf.clamp((Time.time - spawnTime) / SPAWN_DURATION);
            spawnScale = SPAWN_START_SCALE + (1 - SPAWN_START_SCALE) * (1 - Math.pow(1 - p, 3));
        }
        return {
            x: unit.x + Angles.trnsx(unit.rotation, HALO_HEAD_OFFSET, 0),
            y: unit.y + Angles.trnsy(unit.rotation, HALO_HEAD_OFFSET, 0),
            time: Time.time,
            unitRotation: unit.rotation,
            spawnScale: spawnScale * AFX.unitScale(unit, FLARE_FX),
            hpTint: Color.white,
            glowAlpha: 0.18,
            glowScale: 1.08
        };
    },
    onFinalize(snap) {
        snap.glowAlpha = Math.max(snap.glowAlpha, 0.55);
        snap.glowScale = Math.max(snap.glowScale, 1.2);
        snap.glowColor = FLARE_FX.deathTint;
    }
};
AFX.register(FLARE_FX);

// ==========================================
// COSMETIC ABILITY
// ==========================================

const flareHalo = extend(Ability, {

    display: false,

    draw(unit) {
        if (unit == null || !unit.isAdded()) return;
        if (Vars.player == null || unit.team !== Vars.player.team()) return;

        if (unit.type !== UnitTypes.flare) return;

        // Check sprites
        if (
            ringRegion == null ||
            !ringRegion.found() ||
            northArrow == null ||
            !northArrow.found() ||
            eastArrow == null ||
            !eastArrow.found() ||
            southArrow == null ||
            !southArrow.found() ||
            westArrow == null ||
            !westArrow.found()
        ) return;

        const unitId = String(unit.id);

        // ==================================
        // SPAWN GROW ANIMATION
        // ==================================

        if (flareSpawnTimes[unitId] === undefined) {
            flareSpawnTimes[unitId] = Time.time;
        }

        const spawnElapsed =
            Time.time - flareSpawnTimes[unitId];

        const spawnProgress = Mathf.clamp(
            spawnElapsed / SPAWN_DURATION
        );

        // Cubic ease-out
        const easedProgress =
            1 - Math.pow(1 - spawnProgress, 3);

        const spawnScale =
            SPAWN_START_SCALE +
            (1 - SPAWN_START_SCALE) * easedProgress;


        // ==========================================
        // HP-BASED INTENSITY
        // ==========================================

        // Universal health state: continuous, per-unit, eased.
        const hs = AFX.health(unit, FLARE_FX);
        const hpTint = AFX.tint(hs, FLARE_FX);
        const glowColor = AFX.glow(hs, FLARE_FX);
        const glowAlpha = 0.18 + 0.62 * hs.sev;
        const glowScale = 1.08 + 0.20 * hs.sev;
        const particleAlpha = 0.9 - 0.48 * hs.warn + 0.18 * hs.crit;
        const drawScale = spawnScale * hs.wobble * AFX.unitScale(unit, FLARE_FX);
        // Independent flicker per component: never one global blink.
        const fRing = AFX.flicker(hs, 0);
        const fN = AFX.flicker(hs, 1);
        const fS = AFX.flicker(hs, 2);
        const fE = AFX.flicker(hs, 3);
        const fW = AFX.flicker(hs, 4);
        const fSpark = AFX.flicker(hs, 5);
        const lightFlicker = AFX.flicker(hs, 97);


        // ==================================
        // HALO POSITION
        // ==================================

        const offsetX = Angles.trnsx(
            unit.rotation,
            HALO_HEAD_OFFSET,
            0
        );

        const offsetY = Angles.trnsy(
            unit.rotation,
            HALO_HEAD_OFFSET,
            0
        );

        const x = unit.x + offsetX;
        const y = unit.y + offsetY;

        // ==================================
        // RING ROTATION
        // ==================================

        const rotation =
            unit.rotation + Time.time * RING_SPEED;

        // ==================================
        // ARROW ORBIT
        // Directional sprites already face inward at their compass positions.
        // Their position and orientation share the ring's angular speed.
        // ==================================

        const pulse = Mathf.sin(
            Time.time * (Math.PI * 2 / (60 * ARROW_CYCLE))
        ) * ARROW_DISTANCE;

        const orbitRotation =
            unit.rotation + Time.time * ARROW_ORBIT_SPEED;

        const arrowDistance =
            (ARROW_RADIUS - pulse) * drawScale;

        // NORTH
        const northX = Angles.trnsx(
            orbitRotation, 0, arrowDistance
        );

        const northY = Angles.trnsy(
            orbitRotation, 0, arrowDistance
        );

        // SOUTH
        const southX = Angles.trnsx(
            orbitRotation, 0, -arrowDistance
        );

        const southY = Angles.trnsy(
            orbitRotation, 0, -arrowDistance
        );

        // EAST
        const eastX = Angles.trnsx(
            orbitRotation, arrowDistance, 0
        );

        const eastY = Angles.trnsy(
            orbitRotation, arrowDistance, 0
        );

        // WEST
        const westX = Angles.trnsx(
            orbitRotation, -arrowDistance, 0
        );

        const westY = Angles.trnsy(
            orbitRotation, -arrowDistance, 0
        );

        // ==================================
        // RENDER
        // ==================================

        // Save the exact latest frame so the death starts seamlessly.
        let visualState = flareVisualStates[unitId];
        if (visualState == null) {
            visualState = {};
            flareVisualStates[unitId] = visualState;
        }
        visualState.x = x;
        visualState.y = y;
        visualState.time = Time.time;
        visualState.unitRotation = unit.rotation;
        visualState.spawnScale = drawScale;
        visualState.hpTint = hpTint;
        visualState.glowAlpha = glowAlpha;
        visualState.glowScale = glowScale;

        if (AFX.bloomActive()) {
            Draw.draw(Layer.effect + 0.01, () => {
                try {
                    Draw.color(Color.white);
                    Draw.alpha(0.10 * fRing);
                    Draw.rect(
                        ringRegion, x, y,
                        HALO_SIZE * drawScale,
                        HALO_SIZE * drawScale,
                        rotation
                    );

                    Draw.alpha(0.06 * fN);
                    Draw.rect(northArrow, x + northX, y + northY,
                        ARROW_SIZE * drawScale, ARROW_SIZE * drawScale, orbitRotation);
                    Draw.alpha(0.06 * fS);
                    Draw.rect(southArrow, x + southX, y + southY,
                        ARROW_SIZE * drawScale, ARROW_SIZE * drawScale, orbitRotation);
                    Draw.alpha(0.06 * fE);
                    Draw.rect(eastArrow, x + eastX, y + eastY,
                        ARROW_SIZE * drawScale, ARROW_SIZE * drawScale, orbitRotation);
                    Draw.alpha(0.06 * fW);
                    Draw.rect(westArrow, x + westX, y + westY,
                        ARROW_SIZE * drawScale, ARROW_SIZE * drawScale, orbitRotation);

                    for (let i = 0; i < 3; i++) {
                        const particlePhase = (Time.time * 0.035 + i / 3) % 1;
                        const particleAngle = unit.rotation + Time.time * 0.7 + i * 120;
                        const particleRadius = HALO_SIZE * 0.42 * drawScale;
                        const particleX = x + Angles.trnsx(particleAngle, particleRadius, 0);
                        const particleY = y + Angles.trnsy(particleAngle, particleRadius, 0);
                        const particleFade = Math.sin(particlePhase * Math.PI);

                        Draw.alpha(particleAlpha * fSpark * particleFade * 0.12);
                        Fill.circle(particleX, particleY,
                            0.11 * drawScale * (0.7 + 0.3 * particleFade));
                    }
                } finally {
                    Draw.reset();
                }
            });
        }

        Draw.draw(Layer.flyingUnit + 0.01, () => {

            // Tier 1 Aetherium holo emits world light at night; it drifts red as health falls.
            aetheriumDrawNightGlow(x, y, drawScale * lightFlicker, glowColor);

            // Enlarged underlay strengthens the glow while the original sprite
            // pass keeps the arrows and ring details crisp.
            Draw.color(glowColor);
            Draw.alpha(glowAlpha * fRing);
            Draw.rect(
                ringRegion,
                x,
                y,
                HALO_SIZE * glowScale * drawScale,
                HALO_SIZE * glowScale * drawScale,
                rotation
            );

            const glowArrowSize = ARROW_SIZE * glowScale * drawScale;
            Draw.alpha(glowAlpha * fN);
            Draw.rect(northArrow, x + northX, y + northY,
                glowArrowSize, glowArrowSize, orbitRotation);
            Draw.alpha(glowAlpha * fS);
            Draw.rect(southArrow, x + southX, y + southY,
                glowArrowSize, glowArrowSize, orbitRotation);
            Draw.alpha(glowAlpha * fE);
            Draw.rect(eastArrow, x + eastX, y + eastY,
                glowArrowSize, glowArrowSize, orbitRotation);
            Draw.alpha(glowAlpha * fW);
            Draw.rect(westArrow, x + westX, y + westY,
                glowArrowSize, glowArrowSize, orbitRotation);

            // Health tint is multiplied onto the original art without hiding sprite shapes.
            Draw.color(hpTint);
            Draw.alpha(fRing);
            Draw.rect(
                ringRegion,
                x,
                y,
                HALO_SIZE * drawScale,
                HALO_SIZE * drawScale,
                rotation
            );
            Draw.alpha(fN);
            Draw.rect(northArrow, x + northX, y + northY,
                ARROW_SIZE * drawScale, ARROW_SIZE * drawScale, orbitRotation);
            Draw.alpha(fS);
            Draw.rect(southArrow, x + southX, y + southY,
                ARROW_SIZE * drawScale, ARROW_SIZE * drawScale, orbitRotation);
            Draw.alpha(fE);
            Draw.rect(eastArrow, x + eastX, y + eastY,
                ARROW_SIZE * drawScale, ARROW_SIZE * drawScale, orbitRotation);
            Draw.alpha(fW);
            Draw.rect(westArrow, x + westX, y + westY,
                ARROW_SIZE * drawScale, ARROW_SIZE * drawScale, orbitRotation);

            // Small sparks orbit the halo while the unit is alive.
            Draw.color(glowColor);
            for (let i = 0; i < 3; i++) {
                const particlePhase = (Time.time * 0.035 + i / 3) % 1;
                const particleAngle = unit.rotation + Time.time * 0.7 + i * 120;
                const particleRadius = HALO_SIZE * 0.42 * drawScale;
                const particleX = x + Angles.trnsx(particleAngle, particleRadius, 0);
                const particleY = y + Angles.trnsy(particleAngle, particleRadius, 0);
                const particleFade = Math.sin(particlePhase * Math.PI);

                Draw.alpha(particleAlpha * fSpark * particleFade);
                Fill.circle(
                    particleX,
                    particleY,
                    0.11 * drawScale * (0.7 + 0.3 * particleFade)
                );
            }

            Draw.reset();
        });
    }
});

// ==========================================
// REGISTER ABILITY
// ==========================================

UnitTypes.flare.abilities.add(flareHalo);

print("[AETHERIUM] Flare T1 cosmetic registered!");