# ENG14 — engine integration audit

Reference: original 1997 GTA overhead sprites, speed-dependent camera, tank-style pedestrian movement and arcade vehicle handling; Carnage3D (https://github.com/codenamecpp/carnage3d) is an independent engine reference, not an asset source. Exeter keeps its mapped geography and melee-only scope.

| System | Implemented | Manual acceptance still needed |
| --- | --- | --- |
| Camera | Speed zoom, look-ahead, cutaway | Fast turns and narrow streets |
| Movement | Acceleration, gait and recovery | Responsiveness and sliding |
| Driving | Handling profiles, braking and collisions | Vehicle differences, corners and junctions |
| Pedestrians | Avoidance, reactions and crossings | Dense streets and traffic |
| Access | Door and occupant stages | Buses and interrupted animations |
| Combat | Melee, recoil and contact feedback | Timing and balance |
| Police | Searches, foot officers, arrests | Pursuit challenge at every wanted level |
| Visuals | Original artwork and mapped terrain | Day/night and landmark inspection |
| Sound | Pooled positional synthesis | Actual listening and volume balance |
| Mobile | Quality presets and responsive HUD | Real touch device and orientation |

The existing CI workflow now includes production-build headless Chrome startup, map, entry/drive/exit and mobile layout smoke checks. This is not a subjective playtest or visual parity certification. No claim that gameplay matches GTA until real playtesting is complete.

Manual acceptance: complete one contact job, drive through city centre and bridges, test a wreck and water, escape a pursuit, exercise melee and play in both mobile orientations. Record frame pacing, control feel, clipping, traffic, audio and exceptions.
