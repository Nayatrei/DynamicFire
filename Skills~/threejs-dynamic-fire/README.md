# Dynamic Fire for three.js

A skill that sets the objects already in a three.js scene on fire. The fire starts where something touches it, climbs in separate tongues, leaves cracked char, spreads to neighbours and can be put out. It needs no image or sound files.

[한국어](README.ko.md)

## Install

With Node on your computer, run this in your project and pick your AI tool:

```bash
npx skills add https://github.com/Nayatrei/DynamicFire --skill threejs-dynamic-fire
```

Or copy this whole folder (`threejs-dynamic-fire`) yourself: into `.claude/skills/` of your project for Claude Code, into `.agents/skills/` for Codex.

Then ask for what you want:

> Use the threejs-dynamic-fire skill. I want this crate to catch fire where I click it, burn upwards and go out when water hits it.

## The code without the skill

Copy `assets/fire-kit/` (TypeScript) or `assets/dynamic-fire.js` (one file, no build step).

```js
const fires = new FireSystem(renderer, scene, camera);
const fire = fires.add(crate);
fire.ignite(hitPoint);       // light it
fires.update(deltaSeconds);  // every frame, before you render
fire.extinguish();           // put it out
```

[SKILL.md](SKILL.md) has the rest.

## Good to know

- It runs on `WebGLRenderer` (WebGL2) with three.js 0.170 or newer. It does not run on `WebGPURenderer`.
- Quality has three levels. Phones start on the lowest.
- Breaking pieces, fire that crosses terrain and villages, and VR are in the Unity package only.
- MIT licence, Genesis Frameworks.
