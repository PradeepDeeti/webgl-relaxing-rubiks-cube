<div align="center">

# Cube Studio

**An efficient, relaxing and interactive 3D Rubik’s Cube studio with real-time shallow-water wave physics, dynamic surface wetness made for lean, bare-metal efficiency in ~121 KB of pure vanilla JS, direct WebGL 1.0, Canvas 2D, HTML, and CSS.**

[![Live Demo](https://img.shields.io/badge/Live%20Demo-Cube%20Studio-0c1015?style=for-the-badge&labelColor=181e27)](https://regal-cannoli-04b20a.netlify.app/)
![Vanilla JS](https://img.shields.io/badge/Vanilla%20JS-Zero%20Deps-168552?style=for-the-badge&labelColor=181e27)
![Payload](https://img.shields.io/badge/Source-~121%20KB%20unminified-126fa7?style=for-the-badge&labelColor=181e27)
![WebGL 1.0](https://img.shields.io/badge/Renderer-Raw%20WebGL%201.0-d95f18?style=for-the-badge&labelColor=181e27)

<br />

<img src="og-preview.png" alt="Cube Studio — 3D Rubik's Cube floating above a dark reflective shallow-water pool" width="840" />

</div>

---

## Highlights

- **Lean Vanilla JS + Raw WebGL Efficiency** — Built directly on WebGL 1.0 and vanilla JavaScript with zero framework overhead (no Three.js, no React, no scene-graph abstraction, no external fonts, no `.glb` models, and no CDN assets). The entire 3D geometry generator, GLSL shaders, shallow-water PDE solver, input inertia, solver, and UI fit into clean, readable source files (`cube.js`, `renderer.js`, `water.js`, `paint.js`, `style.css`, and `index.html` — ~121 KB unminified), loading instantaneously with minimal memory and GPU overhead.
- **Real-Time Shallow-Water Physics** — A live `128 × 128` 2D wave simulation reacts dynamically as the cube hovers, rotates slices, and plunges corners near the dark reflective pool.
- **Dynamic Surface Wetness & Micro-Droplets** — Individual cubie faces track wetness as they dip toward the waterline, darkening pigments, tightening specular clearcoat highlights, glowing along the meniscus, and forming procedural beaded water droplets that gradually evaporate.
- **Four Curated Studio Finishes** — Switch seamlessly between **Obsidian**, **Champagne**, **Glacier**, and **Noir Sculpture**, updating tile pigments, metallic response, softbox lighting, water tint, and glassmorphic UI tokens together.
- **Sculptural Patterns & Session Telemetry** — Animate classic patterns (*Checkerboard*, *Cube in a Cube*, *Cross*, *Superflip*), track moves, timer, and personal bests in `localStorage`, or enter distraction-free **Zen Showcase Mode**.



## Project Structure

```text
.
├── index.html       # Semantic markup, Popover menus, Open Graph metadata
├── style.css        # Theme tokens, glassmorphism chrome, responsive layout
├── paint.js         # Procedural 2048×2048 micro-grain sticker texture atlas
├── renderer.js      # Procedural 3D cubie/sticker geometry & WebGL cube/reflection shaders
├── cube.js          # Puzzle state, themes, patterns, orbit/drag physics, solver & UI
├── water.js         # 128×128 shallow-water wave PDE solver & WebGL water optics
├── favicon.svg      # Isometric vector cube mark
├── og-preview.png   # Social preview & README hero capture
├── .gitignore
└── README.md
```

---

## Running Locally

Serve the folder with any local server:

```bash
# Python 3
python3 -m http.server 8080

# or Node.js
npx serve .
```

Then open [http://localhost:8080](http://localhost:8080). Or just double-click `index.html`.

---
