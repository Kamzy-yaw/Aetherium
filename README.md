# Aetherium

**An experimental cosmetic and visual effects mod for Mindustry.**

Aetherium is a community-driven experimental mod focused on custom visual effects, animations, and cosmetic enhancements for Mindustry.

## ✨ Features

- **Flare T1** — Custom halo and needle visual effects.
- **Horizon T2** — Enhanced circular halo effects with rotating and pulsating needle animations.
- **Spawn Animation** — Custom unit spawn animations.
- **Halo System** — Dynamic visual effects and cosmetic elements.

## 📁 Project Structure

```text
Aetherium/
├── scripts/
│   ├── cosmetics/
│   │   ├── flare-t1.js
│   │   ├── halo-system.js
│   │   ├── horizon-t2.js
│   │   ├── spawn-animation.js
│   │   └── main.js
├── sprites/
│   └── cosmetics/
├── mod.hjson
└── README.md
```

## 🚀 Installation

1. Download the latest available release.
2. Import the mod into Mindustry using the game's mod manager.
3. Enable Aetherium.
4. Restart the game if required.

## 🧪 Project Status

Aetherium is currently experimental and actively evolving.

Features, visual effects, and implementation details may change between updates.

## 📜 License

License information will be announced separately.

---

**Aetherium** — Bringing custom visuals to Mindustry.
## Aetherium Night Glow

The tier holos include a warm `#FFA665` world-light glow. The internal cycle runs independently of Mindustry's vanilla clock: one full day/night cycle takes 8 minutes of in-game time, with smooth dusk and dawn transitions.

Chat controls (client-side):
- `.night` — force night glow on.
- `.day` — force night glow off.
- `.timecycle` — return to automatic 8-minute cycle.
- `.timecycle status` — show the current mode.

Lighting must be enabled in the map rules for world lights to render. `.night` and `.timecycle` enable lighting in the current local rules when possible.
