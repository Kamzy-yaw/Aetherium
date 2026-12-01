"use strict";

// ==========================================================
// AETHERIUM - POLY T2 TACTICAL HOLOGRAM
// Rotating signal frame, alternating arcs, spawn deployment,
// health-reactive glow and AFX destruction lifecycle.
// Mindustry v8 / Build 160
// ==========================================================

const AFX = require("aetherium-fx");

// -------------------- CONFIG --------------------

const POLY_RING_SIZE = 14.5;
const POLY_SPAWN_DURATION = 60;
const POLY_SPAWN_START_SCALE = 0.015;

// Static idle projection, matching Mono T1: no continuous ring rotation,
// no signal pulsing and no core breathing. The one-shot spawn and death
// sequences remain animated.
const POLY_COCKPIT_OFFSET = -4.0;

const POLY_COLORS = {
    glow: Color.valueOf("8dffbf"),
    energy: Color.valueOf("caffdf"),
    warn: Color.valueOf("75c99a"),
    critical: Color.valueOf("174d35"),
    death: Color.valueOf("d8ffe8")
};

const POLY_DEATH_DURATION = 58;
const POLY_DEATH_HOLD = 8;
const POLY_DEATH_COLLAPSE = 15;
const POLY_DEATH_FLASH = 4;
const POLY_DEATH_BURST =
    POLY_DEATH_DURATION - POLY_DEATH_HOLD -
    POLY_DEATH_COLLAPSE - POLY_DEATH_FLASH;

const POLY_DEATH_SHARDS = 28;

// -------------------- STATE --------------------

const polySpawnTimes = Object.create(null);
const polyVisualStates = Object.create(null);

let polyRingRegion = null;
let polyUpperArcRegion = null;
let polyLowerArcRegion = null;
let polyKnightRegion = null;

// -------------------- HELPERS --------------------

function polyClamp(value) {
    return Mathf.clamp(value);
}

function polyEaseOut(value) {
    const p = polyClamp(value);
    return 1 - Math.pow(1 - p, 3);
}

function polyReady(region) {
    return region != null && region.found();
}

function polyAllSpritesReady() {
    return polyReady(polyRingRegion) &&
        polyReady(polyUpperArcRegion) &&
        polyReady(polyLowerArcRegion) &&
        polyReady(polyKnightRegion);
}

function polyPosition(unit) {
    // Follow Mono T1's elevation-aware anchor, then move the projection
    // slightly backward along the unit's facing axis toward its cockpit.
    const rotation = unit.rotation == null ? 0 : unit.rotation;
    const elevation = unit.elevation == null ? 0 : unit.elevation;
    return {
        x: unit.x + Angles.trnsx(rotation, POLY_COCKPIT_OFFSET, 0),
        y: unit.y + elevation * 0.65 +
            Angles.trnsy(rotation, POLY_COCKPIT_OFFSET, 0),
        rotation: rotation - 90
    };
}

// -------------------- NIGHT LIGHT --------------------

function polyNightFactor() {
    const mode = Core.settings.getString("aetherium-night-mode", "auto");
    if (mode === "night") return 1;
    if (mode === "day") return 0;

    const phase = (Time.time % 28800) / 28800;
    if (phase >= 0.45 && phase < 0.55) {
        const p = (phase - 0.45) / 0.10;
        return p * p * (3 - 2 * p);
    }
    if (phase >= 0.55 && phase < 0.95) return 1;
    if (phase >= 0.95) {
        const p = (phase - 0.95) / 0.05;
        return 1 - p * p * (3 - 2 * p);
    }
    return 0;
}

function polyNightGlow(x, y, alpha, color) {
    if (Vars.headless || Vars.state == null || Vars.state.rules == null) return;
    if (Vars.state.rules.lighting !== true) return;

    const amount = polyNightFactor() * Mathf.clamp(alpha);
    if (amount <= 0.001) return;

    try {
        Drawf.light(
            x, y, Vars.tilesize * 9,
            color == null ? POLY_COLORS.glow : color,
            0.48 * amount
        );
    } catch (error) {
        // Optional world lighting must never interrupt unit drawing.
    }
}

// -------------------- SPAWN DEPLOYMENT --------------------

const polySpawnEffect = new Effect(POLY_SPAWN_DURATION, 54, e => {
    const p = polyClamp(e.fin());
    const out = polyEaseOut(p);
    const fade = 1 - p;

    Draw.z(Layer.effect + 0.02);
    Draw.blend(Blending.additive);

    try {
        // Two expanding signal waves.
        for (let i = 0; i < 2; i++) {
            const delay = i * 0.18;
            if (p < delay) continue;
            const q = polyClamp((p - delay) / (1 - delay));
            Draw.color(i === 0 ? POLY_COLORS.energy : POLY_COLORS.glow);
            Draw.alpha((1 - q) * (0.82 - i * 0.18));
            Lines.stroke(1.25 * (1 - q) + 0.25);
            Lines.circle(e.x, e.y, 1.5 + polyEaseOut(q) * (7.5 + i * 2.2));
        }

        // Tactical signal rays deploy outward from the center.
        for (let i = 0; i < 12; i++) {
            const angle = i * 30 + 15;
            const distance = 1 + out * (5.5 + (i % 3) * 0.8);
            const sx = e.x + Angles.trnsx(angle, distance, 0);
            const sy = e.y + Angles.trnsy(angle, distance, 0);

            Draw.color(i % 3 === 0 ? Color.white : POLY_COLORS.energy);
            Draw.alpha(fade * 0.78);
            Lines.stroke(0.35 + fade * 0.28);
            Lines.line(
                sx, sy,
                sx + Angles.trnsx(angle, 0.9, 0),
                sy + Angles.trnsy(angle, 0.9, 0)
            );
            Fill.circle(sx, sy, 0.13 + fade * 0.10);
        }

        Draw.color(POLY_COLORS.glow);
        Draw.alpha(0.18 * fade);
        Fill.circle(e.x, e.y, 1.5 + out * 3.5);
    } finally {
        Draw.blend();
        Draw.reset();
    }
});

// -------------------- DEATH COLLAPSE --------------------

const polyDeathEffect = new Effect(
    POLY_DEATH_DURATION,
    POLY_RING_SIZE * 8,
    e => {
        const data = e.data || {};
        const p = polyClamp(e.fin());
        const fade = e.fout();
        const collapseEnd = POLY_DEATH_HOLD + POLY_DEATH_COLLAPSE;
        const flashEnd = collapseEnd + POLY_DEATH_FLASH;
        const rotation = data.baseRotation == null ? e.rotation : data.baseRotation;
        const ringRotation = data.ringRotation == null ? rotation : data.ringRotation;
        const scale = data.spawnScale == null ? 1 : data.spawnScale;
        const ringSize = POLY_RING_SIZE * scale;

        Draw.z(Layer.flyingUnit + 0.035);
        Draw.blend(Blending.additive);

        try {
            if (e.time < POLY_DEATH_HOLD) {
                const q = e.time / POLY_DEATH_HOLD;
                Draw.color(POLY_COLORS.death);
                Draw.alpha(0.18 + q * 0.22);
                Fill.circle(e.x, e.y, ringSize * (0.18 + q * 0.12));
            } else if (e.time < collapseEnd) {
                const q = polyEaseOut((e.time - POLY_DEATH_HOLD) / POLY_DEATH_COLLAPSE);
                const shrink = 1 - q * 0.82;

                if (polyReady(polyRingRegion)) {
                    Draw.color(POLY_COLORS.glow);
                    Draw.alpha(0.58 * (1 - q));
                    Draw.rect(
                        polyRingRegion, e.x, e.y,
                        ringSize * shrink * 1.08,
                        ringSize * shrink * 1.08,
                        ringRotation + q * 95
                    );
                }
                if (polyReady(polyUpperArcRegion)) {
                    Draw.color(POLY_COLORS.energy);
                    Draw.alpha(0.72 * (1 - q));
                    Draw.rect(polyUpperArcRegion, e.x, e.y,
                        ringSize * shrink, ringSize * shrink, rotation);
                }
                if (polyReady(polyLowerArcRegion)) {
                    Draw.color(POLY_COLORS.energy);
                    Draw.alpha(0.62 * (1 - q));
                    Draw.rect(polyLowerArcRegion, e.x, e.y,
                        ringSize * shrink, ringSize * shrink, rotation);
                }
                if (polyReady(polyKnightRegion)) {
                    Draw.color(Color.white);
                    Draw.alpha(0.9 * (1 - q));
                    Draw.rect(polyKnightRegion, e.x, e.y,
                        ringSize * shrink, ringSize * shrink, rotation);
                }

                // Inward-moving energy motes.
                for (let i = 0; i < 16; i++) {
                    const angle = i * 22.5 + (i % 2) * 7;
                    const radius = ringSize * (0.78 - q * 0.68);
                    const px = e.x + Angles.trnsx(angle, radius, 0);
                    const py = e.y + Angles.trnsy(angle, radius, 0);
                    Draw.color(i % 4 === 0 ? Color.white : POLY_COLORS.energy);
                    Draw.alpha(0.82 * (1 - q * 0.35));
                    Fill.circle(px, py, 0.18 * (1 - q * 0.35));
                }
            } else if (e.time < flashEnd) {
                const q = (e.time - collapseEnd) / POLY_DEATH_FLASH;
                Draw.color(POLY_COLORS.death);
                Draw.alpha(0.85 * (1 - q * 0.25));
                Fill.circle(e.x, e.y, ringSize * (0.10 + q * 0.08));
                Draw.color(Color.white);
                Draw.alpha(0.95 * (1 - q * 0.35));
                Fill.circle(e.x, e.y, ringSize * (0.045 + q * 0.035));
            } else {
                const q = polyClamp((e.time - flashEnd) / POLY_DEATH_BURST);
                const out = polyEaseOut(q);
                const burstFade = Math.pow(1 - q, 1.25);

                // Expanding signal rings.
                for (let i = 0; i < 3; i++) {
                    const delay = i * 0.14;
                    if (q < delay) continue;
                    const r = polyClamp((q - delay) / (1 - delay));
                    Draw.color(i === 1 ? Color.white : POLY_COLORS.energy);
                    Draw.alpha((1 - r) * (0.82 - i * 0.16));
                    Lines.stroke(1.5 * (1 - r) + 0.25);
                    Lines.circle(e.x, e.y, ringSize * (0.18 + polyEaseOut(r) * (1.45 + i * 0.28)));
                }

                // Knight signal fragments scatter radially.
                for (let i = 0; i < POLY_DEATH_SHARDS; i++) {
                    const angle = i * (360 / POLY_DEATH_SHARDS) + 9;
                    const distance = ringSize * (0.22 + out * (0.8 + (i % 4) * 0.16));
                    const sx = e.x + Angles.trnsx(angle, distance, 0);
                    const sy = e.y + Angles.trnsy(angle, distance, 0);
                    const shard = (1 - q) * (0.55 + (i % 3) * 0.12);

                    Draw.color(i % 5 === 0 ? Color.white : POLY_COLORS.energy);
                    Draw.alpha(burstFade);
                    Fill.rect(sx, sy, shard * 0.7, shard * 2.0,
                        angle + q * 260 * (i % 2 === 0 ? 1 : -1));
                }

                Draw.color(Color.white);
                Draw.alpha(burstFade);
                Fill.circle(e.x, e.y, ringSize * 0.10 * burstFade + 0.15);
            }
        } finally {
            Draw.blend();
            Draw.reset();
        }
    }
);

// -------------------- AFX REGISTRATION --------------------

const POLY_FX = {
    id: "poly",
    type: UnitTypes.poly,

    glow: POLY_COLORS.glow,
    baseTint: Color.white,
    warnTint: POLY_COLORS.warn,
    critTint: POLY_COLORS.critical,
    deathTint: POLY_COLORS.death,
    accent: POLY_COLORS.energy,

    intensity: 0.88,
    flickerSpeed: 1.12,
    flickerDepth: 1.08,

    radius: POLY_RING_SIZE * 0.5,
    timing: {
        hold: POLY_DEATH_HOLD,
        collapse: POLY_DEATH_COLLAPSE,
        flash: POLY_DEATH_FLASH,
        burst: POLY_DEATH_BURST
    },
    rays: 18,
    sparks: 22,
    shockwaves: 3,

    deathEffect: polyDeathEffect,
    snapshots: polyVisualStates,
    spawnTimes: polySpawnTimes,

    rotationOf: snap => snap.baseRotation,

    makeFallback(unit, spawnTime) {
        const pos = polyPosition(unit);
        let spawnScale = 1;

        if (spawnTime !== undefined) {
            const p = polyClamp((Time.time - spawnTime) / POLY_SPAWN_DURATION);
            spawnScale = POLY_SPAWN_START_SCALE +
                (1 - POLY_SPAWN_START_SCALE) * polyEaseOut(p);
        }

        return {
            x: pos.x,
            y: pos.y,
            time: Time.time,
            baseRotation: pos.rotation,
            ringRotation: pos.rotation,
            spawnScale: spawnScale,
            hpTint: new Color().set(Color.white),
            glowAlpha: 0.28,
            glowScale: 1.12
        };
    },

    onFinalize(snap) {
        snap.glowAlpha = Math.max(snap.glowAlpha || 0, 0.62);
        snap.glowScale = Math.max(snap.glowScale || 1, 1.24);
    }
};

AFX.register(POLY_FX);

// -------------------- LOAD SPRITES --------------------

function polyLoadSprites() {
    polyRingRegion = Core.atlas.find("aetherium-poly-t2-ring");
    polyUpperArcRegion = Core.atlas.find("aetherium-poly-t2-signal-upper");
    polyLowerArcRegion = Core.atlas.find("aetherium-poly-t2-signal-lower");
    polyKnightRegion = Core.atlas.find("aetherium-poly-t2-knight");

    print("[AETHERIUM] Poly T2 sprites loaded:");
    print("[AETHERIUM] Frame: " + polyReady(polyRingRegion));
    print("[AETHERIUM] Upper signal: " + polyReady(polyUpperArcRegion));
    print("[AETHERIUM] Lower signal: " + polyReady(polyLowerArcRegion));
    print("[AETHERIUM] Knight core: " + polyReady(polyKnightRegion));
}

Events.on(ClientLoadEvent, polyLoadSprites);

// -------------------- COSMETIC ABILITY --------------------

const polyT2Hologram = extend(Ability, {
    display: false,

    draw(unit) {
        if (unit == null || !unit.isAdded()) return;
        if (Vars.player == null || unit.team !== Vars.player.team()) return;
        if (unit.type !== UnitTypes.poly || !polyAllSpritesReady()) return;

        const key = String(unit.id);
        const pos = polyPosition(unit);

        if (polySpawnTimes[key] === undefined) {
            polySpawnTimes[key] = Time.time;
            polySpawnEffect.at(pos.x, pos.y, 0, POLY_COLORS.energy);
        }

        const elapsed = Time.time - polySpawnTimes[key];
        const spawnProgress = polyClamp(elapsed / POLY_SPAWN_DURATION);
        const spawnEase = polyEaseOut(spawnProgress);
        const spawnScale = POLY_SPAWN_START_SCALE +
            (1 - POLY_SPAWN_START_SCALE) * spawnEase;

        // Universal AFX health state, shared with the other Aetherium tiers.
        const hs = AFX.health(unit, POLY_FX);
        const hpTint = AFX.tint(hs, POLY_FX);
        const glowColor = AFX.glow(hs, POLY_FX);

        const drawScale = spawnScale * hs.wobble * AFX.unitScale(unit, POLY_FX);
        const ringSize = POLY_RING_SIZE * drawScale;

        const baseRotation = pos.rotation;
        // Fixed orientation and fixed layer dimensions during idle.
        const ringRotation = baseRotation;
        const upperArcAlpha = 1;
        const lowerArcAlpha = 1;
        const upperArcScale = 1;
        const lowerArcScale = 1;
        const knightPulse = 1;
        const glowAlpha = 0.20 + 0.56 * hs.sev;
        const glowScale = 1.10 + 0.25 * hs.sev;

        const fRing = AFX.flicker(hs, 0);
        const fUpper = AFX.flicker(hs, 1);
        const fLower = AFX.flicker(hs, 2);
        const fKnight = AFX.flicker(hs, 3);
        const lightFlicker = AFX.flicker(hs, 97);

        // Snapshot the exact live pose for the shared AFX destruction lifecycle.
        let snap = polyVisualStates[key];
        if (snap == null) {
            snap = {};
            polyVisualStates[key] = snap;
        }
        snap.x = pos.x;
        snap.y = pos.y;
        snap.time = Time.time;
        snap.baseRotation = baseRotation;
        snap.ringRotation = ringRotation;
        snap.spawnScale = drawScale;
        snap.hpTint = new Color().set(hpTint);
        snap.glowAlpha = glowAlpha;
        snap.glowScale = glowScale;

        const upperSize = ringSize * upperArcScale;
        const lowerSize = ringSize * lowerArcScale;
        const knightSize = ringSize * knightPulse;

        if (AFX.bloomActive()) {
            Draw.draw(Layer.effect + 0.01, () => {
                try {
                    Draw.color(Color.white);
                    Draw.alpha(0.075 * fRing * spawnEase);
                    Draw.rect(polyRingRegion, pos.x, pos.y,
                        ringSize, ringSize, ringRotation);

                    Draw.alpha(0.085 * fUpper * upperArcAlpha * spawnEase);
                    Draw.rect(polyUpperArcRegion, pos.x, pos.y,
                        upperSize, upperSize, baseRotation);

                    Draw.alpha(0.085 * fLower * lowerArcAlpha * spawnEase);
                    Draw.rect(polyLowerArcRegion, pos.x, pos.y,
                        lowerSize, lowerSize, baseRotation);

                    Draw.alpha(0.18 * fKnight * spawnEase);
                    Draw.rect(polyKnightRegion, pos.x, pos.y,
                        knightSize, knightSize, baseRotation);
                } finally {
                    Draw.reset();
                }
            });
        }

        Draw.draw(Layer.flyingUnit + 0.015, () => {
            try {
                polyNightGlow(pos.x, pos.y, drawScale * lightFlicker, glowColor);

                // Soft glow underlay.
                Draw.color(glowColor);
                Draw.alpha(glowAlpha * fRing * spawnEase);
                Draw.rect(polyRingRegion, pos.x, pos.y,
                    ringSize * glowScale, ringSize * glowScale, ringRotation);

                Draw.alpha(glowAlpha * fUpper * upperArcAlpha * spawnEase);
                Draw.rect(polyUpperArcRegion, pos.x, pos.y,
                    upperSize * glowScale, upperSize * glowScale, baseRotation);

                Draw.alpha(glowAlpha * fLower * lowerArcAlpha * spawnEase);
                Draw.rect(polyLowerArcRegion, pos.x, pos.y,
                    lowerSize * glowScale, lowerSize * glowScale, baseRotation);

                Draw.alpha(glowAlpha * fKnight * spawnEase);
                Draw.rect(polyKnightRegion, pos.x, pos.y,
                    knightSize * glowScale, knightSize * glowScale, baseRotation);

                // Crisp HD artwork.
                Draw.color(hpTint);
                Draw.alpha(fRing * spawnEase);
                Draw.rect(polyRingRegion, pos.x, pos.y,
                    ringSize, ringSize, ringRotation);

                Draw.alpha(fUpper * upperArcAlpha * spawnEase);
                Draw.rect(polyUpperArcRegion, pos.x, pos.y,
                    upperSize, upperSize, baseRotation);

                Draw.alpha(fLower * lowerArcAlpha * spawnEase);
                Draw.rect(polyLowerArcRegion, pos.x, pos.y,
                    lowerSize, lowerSize, baseRotation);

                Draw.alpha(fKnight * spawnEase);
                Draw.rect(polyKnightRegion, pos.x, pos.y,
                    knightSize, knightSize, baseRotation);
            } finally {
                Draw.reset();
            }
        });
    }
});

// -------------------- REGISTER --------------------

UnitTypes.poly.abilities.add(polyT2Hologram);
print("[AETHERIUM] Poly T2 tactical hologram registered.");
