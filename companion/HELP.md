## GarageCube MadMapper 6

Controls [MadMapper 6](https://madmapper.com) over OSC. Live state (levels, freezes, surfaces, fixtures, modules, active bank, cues playing, conductors…) is read through MadMapper's **OSC Query** server, which also fills the lists of media, surfaces, fixtures, modules, cues and parameters. For MadMapper 5, use the _GarageCube: MadMapper 5_ module: both modules share the same actions, feedbacks, variables and presets for everything the two versions have in common.

### Setup

1. In MadMapper, open **Preferences > OSC**: note the **Input Port** (usually **8010**) and keep **Enable Bonjour Discovery** checked.
2. In Companion, add the connection and either pick MadMapper in the **Bonjour** list, or type the IP address of the computer running MadMapper (`127.0.0.1` on the same computer).
3. **OSC input port** = MadMapper's Input Port (8010). **OSC Query port** = the same port as the OSC input (**8010**) on MadMapper 6.1.5; if the connection stays red, try the next port (8011). Choosing MadMapper in the Bonjour list fills in the right port.

The connection turns green once OSC Query answers. If it stays red, commands are still sent, but lists, feedbacks and variables won't update. On a Mac, `lsof -nP -iTCP -sTCP:LISTEN | grep -i mad` shows the ports MadMapper listens on.

The module only reads the small parts of MadMapper 6's parameter tree it needs; the full tree is several MB.

Master levels, surfaces and fixtures arrive as they change: the module subscribes over OSC Query **LISTEN** to the ones your buttons and variables use, so it does not poll them. Media, cues and conductors are still polled, since MadMapper does not push them. If MadMapper does not offer LISTEN, or the connection for it drops, everything is polled. The **Receive master, surfaces and fixtures as they change** setting switches LISTEN off.

#### MadMapper 6.1 and 6.2

MadMapper 6.2 moved the cue banks from `/timelines` to `/show` and renamed the grid: columns are **tasks** and rows are **lines** (`scenes_N`, `cues_N`). The module finds which one the open project uses and sends to the right addresses, so the same buttons work with both. The actions keep the words column and row; on 6.2 they mean task and line.

Banks are chosen by name, as MadMapper lists them (`Bank-1`, or any name you gave them). In 6.2 a conductor is a bank of its own (`Bank-1_Conductor`): the conductor actions, feedbacks and presets list those banks, and the cue actions list the others.

#### Options

- **Edition**: _Light_ (the default) keeps a reduced set of actions and feedbacks (master level and colour, movie playback / position / audio level, surfaces (and their visible state), fixtures, cues, banks, scenes, columns, conductor transport / loop / markers, timeline editor transport, fullscreen, preview text, custom OSC). _Full_ offers everything. Buttons that use something outside the light set stop working when you switch from Full to Light; they work again when you switch back.\n- **Listen for OSC feedback on port**: optional, to receive the values MadMapper sends back.

### Actions

Actions marked ★ exist only in this module; all the others behave the same way in the MadMapper 5 and 6 modules.

| Topic                      | Actions                                                                                                                                                                                                           |
| -------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Master                     | Levels (master, video, audio, DMX, laser, audio input gain), engine speed, freezes, test pattern, info and cursors on outputs, video / laser / DMX colour                                                         |
| BPM                        | Set / adjust tempo, tap, resync, Ableton Link                                                                                                                                                                     |
| Media                      | Select (by name, index, next / previous), next / previous of a type, select / assign / assign to all surfaces / restart, add / remove a file                                                                      |
| Movies and image sequences | Play, play backward, pause, play / pause toggle, restart, previous / next frame, looping mode, play speed, jump to a position (%), audio on / off and level                                                       |
| Modules                    | Select, activate / deactivate                                                                                                                                                                                     |
| Surfaces                   | Show / hide, opacity, colour, blend mode, FX on / off, select                                                                                                                                                     |
| Fixtures                   | Luminosity, on / off, colour, select — for a single DMX fixture or a whole group                                                                                                                                  |
| Outputs                    | Video output settings (enable, test pattern, NDI, Syphon / Spout, loopback, desktop window), save a snapshot; laser output settings ★, DMX outputs and buffers ★, ILDA frames                                     |
| Cues                       | Select bank, play a cue (grid position, current column, or name), play a scene, start a column (number, next, previous), navigate (next / previous row or column), fade time / position / loop points of a cell ★ |
| Conductor ★                | Transport (play, pause, toggle, stop, from start, markers), loop, position / speed / loop points, go to a marker                                                                                                  |
| Timeline editor ★          | Play, pause, stop, record, loop, frame and marker navigation                                                                                                                                                      |
| Application                | Fullscreen, preview text, MadLight recorder                                                                                                                                                                       |
| Generic                    | Any parameter (every writable parameter outside the cue grid), custom OSC message, refresh project                                                                                                                |

All lists are read from the open project and refreshed every few seconds, or right away with _Refresh project_. You can always type a name by hand or use variables. To find the address of any other parameter, right-click it in MadMapper and choose **Copy OSC address**.

### Feedbacks

Freeze / test pattern active, Ableton Link, media selected, movie playing / paused, **movie time** (time left, played or total, as mm:ss on the button, red under a chosen number of seconds), module active, surface visible, fixture or group on, output setting on, bank active, **cue playing**, **scene playing**, **a cue of the column playing**, any parameter compared to a value, any parameter value, MadMapper reachable, conductor playing / paused / stopped ★.

The "playing" feedbacks are read from MadMapper (`<bank>/setup`): they follow cues started from Companion, the mouse or anything else. On MadMapper 6.2 this has not been confirmed yet: in the projects we checked, `setup` stayed empty. The conductor state is the last command sent, as MadMapper does not report it.

### Variables

Master levels (%), `engine_speed`, `bpm`, `ableton_link`, freezes, `test_pattern`, `selected_media`, `media_count`, `active_bank`, for each movie (up to 16) `movie_…_total` / `_elapsed` / `_remaining` as mm:ss, `bank_N_last_cue`, and for each module, surface and fixture (up to 64 each) `module_…_active`, `surface_…_visible` / `_opacity`, `fixture_…_on` / `_luminosity`, per cue bank `bank_N_playing_cues` ★ and per conductor `bank_N_state`, `bank_N_position`, `bank_N_speed`, `bank_N_loop` ★. Plus `osc_query_connected` and `last_sent`. `N` is the number of a bank called `Bank-N`, and the name of any other bank (`bank_lines_playing_cues`, `bank_bank_1_conductor_state`).

### Presets

Master, conductor transport per conductor ★, the cue grid of the first bank (cues by position, named and coloured like in MadMapper, scene of each column, current column, columns, navigation, banks), one button per cue of the project in its MadMapper colour, surfaces, fixture groups and fixtures, modules, video outputs, media (with one time-left button per movie), connection status.

### Notes

- Sending a predefined address bypasses the input range, output range and filtering set in MadMapper's Controls dialog.
- Shutdown, restart and quit commands are deliberately not offered as actions.
