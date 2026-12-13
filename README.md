# Hexfall Starforge

[![competition](https://make.fun/badge/best-turn-based-tactics-game-20261213-1600.svg)](https://make.fun/bounty/best-turn-based-tactics-game-20261213-1600)
[![rank](https://make.fun/badge/best-turn-based-tactics-game-20261213-1600/gshop0164-commits/tactics-14dec-b-hexfall/rank.svg)](https://make.fun/bounty/best-turn-based-tactics-game-20261213-1600)
[![reward](https://make.fun/badge/best-turn-based-tactics-game-20261213-1600/gshop0164-commits/tactics-14dec-b-hexfall/reward.svg)](https://make.fun/bounty/best-turn-based-tactics-game-20261213-1600)

Hex-grid mech tactics on a shattered moon. Four mechs — Lancer, Bruiser, Warden,
Arclight — against a rogue foundry's drones, heavy and relay turret.

- **Heat is the resource:** every shot heats your mech; heat falls each turn,
  venting sheds 50, and at 100 you overheat and lose a turn.
- **Overwatch:** spend your action to reaction-fire at the first enemy that
  moves into range and line of sight. The drones do it back.
- **Two ways to win:** scrap every drone, or stand on and capture all three
  starforge relays (drones can recapture them).
- Craters give cover, crystals block sight (missiles arc over), shields
  regenerate, the Arc Coil chains, scatter cannons splash.
- Abilities: Dash, Ram-and-push, Repair, EMP stun. Battle log, hit previews,
  heat gauges, beams and particles. Mouse + keyboard (Tab / O / V / Space / R / H).

## Play

```sh
node serve.ts        # http://localhost:8080
```

Or open `game/index.html` — plain static files, no build, no network.

## Hand in

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts
```

MIT licensed. Original code, art and names.
