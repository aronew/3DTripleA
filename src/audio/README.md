# src/audio — Synthesized audio (owner: E)

`install(ctx)` sets `ctx.audio` (class `AudioSystem`). No samples: SFX are DSP recipes in `sfx.js` (pure JS, deterministic,
rendered once to AudioBuffers in the background after unlock); music and ambience are generative WebAudio graphs (`music.js`).
The AudioContext is created on the first user gesture (pointer/key/touch) — before that every call is a silent no-op.

## API
- `ctx.audio.play(name, {volume, pitch, pos:{x,z}, pan, bus:'sfx'|'ui'|'amb'|'music', reverb, delay, variant, loop, detune, important})` → `{stop(fade)}` | null
- `setIntensity(x|null, holdSec)` (override the automatic combat intensity), `setBoss(bool)`, `setTheme('ember'|'kharon'|'ilyth'|'varn')`, `setMuted(bool)`, `list()`, `stats()`, `unlock()`

Mixer: buses music/sfx/amb/ui → master → glue compressor (−16 dB, 3:1) → brick-wall limiter (−2.5 dB, 20:1) → out.
Shared procedural convolution reverb (sfx + music sends). Volumes from settings `masterVolume, musicVolume, sfxVolume,
ambienceVolume, uiVolume` applied live (`settings.onChange`, perceptual curve v^1.7). Spatialisation: stereo pan by the camera's
right vector + distance attenuation relative to the player (fallback: camera ground target). Voice limits per sound + 40 global.
Pitch jitter ±4 % deterministic per play (counter hash); multi-variant sounds (footstep ×4, hit_click ×3 …) rotate.

## Events consumed → sounds
| Event | Sound design |
|---|---|
| `swing` | `swing_light`/`swing_heavy` whoosh, pitch by weapon weight & combo step; + `swing_ember` crackle (ember weapons) / void undertone |
| `hit` | layered: `hit_click` transient + `hit_body` thump + element layer (`hit_sizzle` ember, `hit_zap` arc, `hit_void` void, `hit_metal` for armored/boss physical) + `heavy_boom` (heavy) + `crit_chime` + `kill_burst`; blocked = metal ring; DoT ticks = quiet element layer |
| `player:damaged` / `player:death` | `hurt` / low sting, music ducks |
| `death` | `death_enemy` dissolve; boss → `explosion` + `boss_phase`, boss layer off |
| `telegraph` | enemy bark by class (`attackClass`/`kind`, else inferred from shape): charge = `bark_charge` rising whine, cast = `bark_cast` crackle, slam = `bark_slam`, melee = `bark_melee`, boss = `bark_boss` |
| `dash`, `footstep` | `dash` whoosh, soft `footstep` (enemies quieter/spatial, bosses heavy) |
| `projectile:spawn/impact/expire` | `proj_fire`/`proj_fire_arc`; enemy projectiles carry a spatial `proj_hum` loop (max 4); impact click or `explosion` (AoE) |
| `status:apply` | `status_burn` / `status_shock` / `status_corrode` |
| `pickup`, `loot:drop`, `heal`/`player:heal` | `pickup`, `loot_drop`, `heal` |
| `boss:phase`, `room:clear` | `boss_phase` + boss music layer; `room_clear` resolve chord + intensity reset |
| `gun:fire {entity, kind, muzzle}` | rifle `gun_rifle` (crack + chamber thump + slapback), pistol `gun_pistol`, scatter `gun_scatter` (sub boom + blast + rattle), cannon `gun_cannon`; `beam` → `beam_start` then a looping `beam_hum` per entity held while fire events keep arriving (< 0.15 s gap), `beam_stop` on release |
| `gun:reload` / `gun:overheat` / `gun:dry` / `gun:beam:stop` | `gun_reload` (mag out, slide, mag in + bolt), `gun_overheat` (vent hiss + warning beeps), `gun_dry` click, end beam |
| `ui:click/hover/confirm/back/open/close` | UI bus ticks/chimes; `audio:play {name,…}` generic |
| `scene:entered` | theme: dungeon `params.planet` → kharon/ilyth/varn, lab → kharon, hub/title → ember |
| (polled 20 Hz) | low-health heartbeat (< 30 % HP, rate rises as HP falls); combat intensity from events + live enemy count |

Music: 3 layers on a shared harmonic clock per theme (scale/progression/tempo) — explore (detuned-saw pads, sub drone, FM bells
with tempo delay), combat (pulse bass, toms, hats, staccato ostinato), boss (formant choir, war drums, brass stabs) — cross-faded
by intensity. Ambience beds: kharon forge rumble + crackles/clanks, ilyth air + drips + glass tones, varn wind + void hum +
gusts, ember station hum + vents + clanks.

QA: `node tools/audio_analyze.mjs --png a,b` (renders every SFX to WAV with peak/RMS/crest/clip/NaN/onset + ffmpeg
spectrogram PNGs) and the audition page `tools/viewers/e_sfx.html` (click any sound; "Run analysis" renders all SFX through the
real mixer and 14 s music+ambience per theme via OfflineAudioContext; scripted: `--script tools/viewers/e_audio_offline.mjs`).
Tests: `tests/audio.sfx.test.js`.
