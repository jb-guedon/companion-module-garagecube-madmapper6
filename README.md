# companion-module-garagecube-madmapper6

[Bitfocus Companion](https://bitfocus.io/companion) module for [MadMapper 6](https://madmapper.com) (GarageCube).

- Commands are sent over OSC, using the predefined addresses documented in the
  [OSC Commands & Channels List](https://docs.madmapper.com/madmapper/6/11.-live-performance-and-control/osc-commands-and-channels-list).
- Choose the **Light** (default) or **Full** edition in the connection settings. Light keeps a reduced set of actions, feedbacks and presets; buttons using something else stop working until you go back to Full.
- Live state (feedbacks, variables, media / bank / marker / cue lists) is read through MadMapper's OSC Query server (on the same port as the OSC input, 8010, in MadMapper 6.1.5; announced via Bonjour as `_oscjson._tcp`). Only small branches are polled; the cue grid state comes from `<bank>/setup`. When MadMapper offers OSC Query LISTEN, the parameters of `/master`, `/surfaces` and `/fixtures` that buttons and variables read are pushed over its websocket instead, and those branches are only re-read with the structure.
- Cue banks are read from `/timelines` (MadMapper 6.1) or `/show` (6.2), whichever the open project answers on, and addressed by name.
- Optional: values sent back by MadMapper over OSC can be received on a local UDP port.

See [companion/HELP.md](./companion/HELP.md) for the user documentation.

Requires Companion 5.0 or later (module API 2.1, Node 26).

## Development

```sh
yarn install
yarn dev        # tsc in watch mode
yarn lint
yarn package    # builds garagecube-madmapper6-x.y.z.tgz, importable in Companion > Modules
```

To load the module from source, point Companion's _Developer modules path_ (in the launcher settings) at the folder that contains this repository, then run `yarn dev`.

### Layout

`src/common/` is shared with the MadMapper 5 module and must stay identical in both repositories: the actions, feedbacks, variables and presets the two versions have in common are written once there, and only `src/dialect.ts` says how this version names things (`/media` for media, `/timelines/<bank>` or `/show/<bank>` for banks…).

| File                                                                  | Role                                                                                                                      |
| --------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| `src/common/actions.ts`, `feedbacks.ts`, `variables.ts`, `presets.ts` | What both versions have: master, BPM, media, modules, surfaces, fixtures, video outputs, cues, application, Any parameter |
| `src/common/oscquery.ts`, `osc.ts`, `config.ts`, `util.ts`            | OSC Query reading, OSC encoding, configuration, shared names                                                              |
| `src/dialect.ts`                                                      | MadMapper 6 addresses (media root, bank root, cue paths, navigation…), in the 6.1 and the 6.2 cue layout                  |
| `src/structure.ts`                                                    | What is read from the project (media, fixtures, cues…)                                                                    |
| `src/actions.ts`, `feedbacks.ts`, `variables.ts`, `presets.ts`        | Shared definitions plus the ones only MadMapper 6 has (conductor, timeline editor, laser outputs, buffers, cell settings) |
| `src/main.ts`                                                         | Instance: OSC sending, OSC Query polling, cue state, feedback listener                                                    |
| `src/listen.ts`                                                       | OSC Query LISTEN over MadMapper's websocket, for /master, /surfaces and /fixtures                                         |
| `src/upgrades.ts`                                                     | Migration of buttons made with older versions                                                                             |
