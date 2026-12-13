/**
 * The shot library: every recordable scene of the game. The recorder finds the event in a repeatable match (seed) and films it.
 *   sport, seed        which match
 *   events / secret    what to wait for (id prefixes in src/events), nth = skip the first n, force = start a set piece
 *   before, seconds    seconds before the decisive instant, length of the clip
 *   view               tall 1080x1920 (default), wide 2340x1080 (what a phone shows) or menu (tall with bigger type)
 *   hud                false = clean picture
 *   rig                camera flown around a subject (what the in-game drone can do); without it the robot plays with the game's own camera
 *   pilot              the rig is flown with the two sticks of the in-game drone
 *   ramp               [[seconds from the decisive instant, speed], ...] slow motion
 *   natural            do not prefer the wanted events: take them when the match plays them by itself
 *   ui                 menus: list of taps and scrolls instead of a match
 */
const HIT = [[-0.45, 1], [-0.1, 0.22], [0.45, 0.22], [0.9, 1]]; // slow motion around the decisive instant
const DEMO = { money: 6450, subs: 2140, views: 48300, matches: 17, levels: { 'pass-basket': 1, 'pass-tennis': 1, 'pass-boxe': 1, mic: 1, track: 1, lens: 1, steady: 1 },
  videos: [['Rapito dagli alieni!', 'calcio', 5, 12400, 620], ['Buca in uno!', 'golf', 5, 9800, 490], ['Contropiede e schiacciata!', 'basket', 4, 6200, 310], ['Braccia al cielo!', 'ciclismo', 5, 5900, 295], ['Montante!', 'boxe', 5, 4100, 205]].map(([label, sport, stars, views, money]) => ({ label, sport, stars, views, money })) }; // invented career save

// Menus are filmed in vertical format, below the badge of the series. The demo career has no saved clips, so its "Clip unavailable" labels are left out.
const MENU = '#career,#start{padding-top:100px!important;justify-content:flex-start!important}.cr-row>small{display:none}#start .sports:not(.modes){display:flex!important;flex-wrap:wrap!important;justify-content:center!important;width:410px!important;max-width:410px!important}#start .sports:not(.modes) button{flex:0 0 auto!important;width:auto!important;min-width:0!important}';

export const SHOTS = {
  // ---------------------------------------------------------------- football
  'calcio-gol': { sport: 'calcio', seed: 3, natural: true, events: ['contropiede'], before: 4, seconds: 8, wide: 0.8 },
  'calcio-gol-low': { sport: 'calcio', seed: 3, natural: true, events: ['contropiede'], before: 2.2, seconds: 5, hud: false, ramp: HIT, rig: { focus: 'striker', mix: ['ball', 0.3], az: [-62, -38], el: [5, 8], dist: [5, 6.5], fov: [40, 46], follow: 10 } },
  'calcio-gol-miss': { sport: 'calcio', seed: 3, natural: true, events: ['contropiede'], before: 2.5, seconds: 5.5, miss: true, css: '.result{display:none!important}' },
  'calcio-rigore': { sport: 'calcio', seed: 6, force: { kind: 'penalty' }, events: ['rigore'], before: 2.2, seconds: 5.5, hud: false, ramp: [[-0.3, 1], [0, 0.3], [0.8, 0.3], [1.2, 1]], rig: { focus: 'keeper', mix: ['ball', 0.4], az: [-72, -80], el: [9, 12], dist: [13, 9], fov: 34 } },
  'calcio-punizione': { sport: 'calcio', seed: 4, force: { kind: 'freeKick', after: 8 }, events: ['punizione'], before: 3, seconds: 6.5, wide: 0.9 },
  'calcio-angolo': { sport: 'calcio', seed: 5, force: { kind: 'corner' }, events: ['angolo'], before: 2.5, seconds: 6, hud: false, rig: { focus: 'ball', az: [-50, -20], el: [14, 9], dist: [11, 8], fov: 46 } },
  'calcio-fallo': { sport: 'calcio', seed: 4, natural: true, events: ['fallo'], before: 2, seconds: 6, wide: 0.9 },
  'calcio-invasione': { sport: 'calcio', seed: 3, events: ['invasione'], before: 3.5, seconds: 8, hud: false, rig: { focus: 'fan', az: [-20, 25], el: [9, 14], dist: [8, 10], fov: 44, follow: 5 } },
  'calcio-stella': { sport: 'calcio', seed: 4, params: { rare: '' }, events: ['stella'], before: 3, seconds: 7, wide: 1 },
  'calcio-drone': { sport: 'calcio', seed: 3, natural: true, events: ['contropiede'], before: 4, seconds: 8, pilot: true, droneBattery: 60, rig: { focus: 'ball', az: [-70, -40], el: [35, 18], dist: [16, 10], fov: 48, follow: 4 } },
  'calcio-phone': { sport: 'calcio', seed: 3, natural: true, events: ['contropiede'], before: 4, seconds: 9, view: 'wide' },
  'calcio-phone-assist': { sport: 'calcio', seed: 1, natural: true, events: ['tiro-parato'], before: 4, seconds: 8, view: 'wide', assist: true },
  'calcio-replay': { sport: 'calcio', seed: 3, natural: true, events: ['contropiede'], before: -1.2, seconds: 12, view: 'wide', replay: true },
  // ---------------------------------------------------------------- basketball
  'basket-schiacciata': { sport: 'basket', seed: 6, natural: true, events: ['b-contropiede'], before: 0.7, seconds: 5, hud: false, ramp: [[0, 1], [0.08, 0.28], [0.6, 0.28], [1, 1]], rig: { focus: 'driver', mix: ['ball', 0.4], az: [-75, -35], el: [-2, -8], dist: [5.5, 4.6], fov: [48, 54], lift: 0.6, follow: 10 } },
  'basket-schiacciata-play': { sport: 'basket', seed: 1, natural: true, events: ['b-contropiede'], before: 3, seconds: 7, wide: 0.85 },
  'basket-tripla': { sport: 'basket', seed: 2, natural: true, events: ['b-tripla'], before: 2.2, seconds: 5.5, hud: false, rig: { focus: 'shooter', mix: ['ball', 0.45], az: [-118, -92], el: [4, 12], dist: [5, 6.5], fov: [42, 50] } },
  'basket-liberi': { sport: 'basket', seed: 4, natural: true, events: ['b-liberi-2'], before: 3, seconds: 7, wide: 0.9 },
  'basket-drone': { sport: 'basket', seed: 3, natural: true, events: ['b-contropiede'], before: 4, seconds: 7.5, pilot: true, droneBattery: 60, rig: { focus: 'ball', az: [-40, 30], el: [38, 22], dist: [11, 8], fov: 50, follow: 4 } },
  'basket-phone': { sport: 'basket', seed: 1, natural: true, events: ['b-contropiede'], before: 4, seconds: 8, view: 'wide' },
  // ---------------------------------------------------------------- boxing
  'boxe-knockdown': { sport: 'boxe', seed: 1, natural: true, events: ['x-knockdown'], before: 1.2, seconds: 6, hud: false, ramp: [[-0.3, 1], [-0.05, 0.12], [0.35, 0.12], [0.8, 1]], rig: { focus: 'pair', inward: true, az: [-30, 15], el: [6, 12], dist: [2.5, 3], fov: [52, 56], follow: 6, free: true } },
  'boxe-knockdown-play': { sport: 'boxe', seed: 1, natural: true, events: ['x-knockdown'], before: 3, seconds: 7.5 },
  'boxe-montante': { sport: 'boxe', seed: 1, natural: true, events: ['x-uppercut'], before: 1.2, seconds: 4.5, hud: false, ramp: [[-0.3, 1], [-0.05, 0.12], [0.3, 0.12], [0.7, 1]], rig: { focus: 'pair', inward: true, az: [40, 5], el: [5, 10], dist: [2.5, 2.8], fov: 52, free: true } },
  'boxe-invasione': { sport: 'boxe', seed: 2, natural: true, events: ['x-invasione'], before: 3.5, seconds: 8, hud: false, rig: { focus: 'fan', az: [-15, 15], el: 10, dist: [5.5, 4.5], fov: 48, follow: 4 } },
  'boxe-phone': { sport: 'boxe', seed: 1, natural: true, events: ['x-hook', 'x-knockdown', 'x-uppercut'], before: 3.5, seconds: 7.5, view: 'wide' },
  'boxe-wide-mistake': { sport: 'boxe', seed: 1, natural: true, events: ['x-hook'], before: 2.5, seconds: 5.5, wide: 2.6 },
  // ---------------------------------------------------------------- tennis
  'tennis-ace': { sport: 'tennis', seed: 3, natural: true, events: ['t-ace'], before: 1.6, seconds: 5, hud: false, ramp: [[-0.9, 1], [-0.6, 0.35], [-0.1, 0.35], [0.3, 1]], rig: { focus: 'a', az: [-115, -100], el: [5, 14], dist: [5.5, 7], fov: [42, 48], lift: 0.5 } },
  'tennis-smash': { sport: 'tennis', seed: 1, natural: true, events: ['t-smash'], before: 2, seconds: 5, hud: false, ramp: HIT, rig: { focus: 'a', az: [60, 20], el: [2, 6], dist: [4.5, 5], fov: 44, lift: 0.5 } },
  'tennis-play': { sport: 'tennis', seed: 1, natural: true, events: ['t-smash'], before: 3, seconds: 7, wide: 0.9 },
  'tennis-drone': { sport: 'tennis', seed: 2, natural: true, events: ['t-rovescio'], before: 4, seconds: 7.5, pilot: true, droneBattery: 60, rig: { focus: 'ball', lockY: 0.5, az: [-90, -70], el: [40, 30], dist: [13, 11], fov: 50, follow: 2 } },
  // ---------------------------------------------------------------- volleyball
  'pallavolo-schiacciata': { sport: 'pallavolo', seed: 1, natural: true, events: ['v-spike'], before: 1.6, seconds: 5, hud: false, ramp: HIT, rig: { focus: 'hitter', mix: ['ball', 0.35], az: [-70, -35], el: [-6, -2], dist: [4.6, 5.2], fov: [48, 52], lift: 0.5 } },
  'pallavolo-muro': { sport: 'pallavolo', seed: 2, natural: true, events: ['v-block'], before: 1.6, seconds: 5, hud: false, ramp: HIT, rig: { focus: 'ball', az: [50, 20], el: [-4, 4], dist: [6.5, 5.5], fov: 48 } },
  'pallavolo-play': { sport: 'pallavolo', seed: 1, natural: true, events: ['v-spike'], before: 4, seconds: 8, wide: 0.9 },
  // ---------------------------------------------------------------- golf (always flown with the drone)
  'golf-drive': { sport: 'golf', seed: 2, natural: true, events: ['g-drive'], before: 8, seconds: 9.5, pilot: true, grip: 3, rig: { focus: 'ball', behind: true, az: [24, -16], el: [12, 26], dist: [7, 14], fov: [46, 54], follow: 8 } },
  'golf-tee': { sport: 'golf', seed: 1, natural: true, events: ['g-tee3'], before: 7.4, seconds: 4.5, hud: false, rig: { focus: 'golfer', behind: true, az: [150, 40], el: [3, 8], dist: [4, 5], fov: [40, 46] } },
  'golf-ace': { sport: 'golf', seed: 1, params: { rare: '' }, natural: true, events: ['g-ace'], before: 8.5, seconds: 12, pilot: true, grip: 3, rig: { focus: 'ball', behind: true, az: [20, -20], el: [14, 30, 18], dist: [8, 15, 5], fov: [48, 44], follow: 8 } },
  'golf-acqua': { sport: 'golf', seed: 2, events: ['g-drive-water', 'g-tee3-water', 'g-approach-water'], before: 5, seconds: 7, pilot: true, grip: 3, rig: { focus: 'ball', behind: true, az: [16, -10], el: [20, 14], dist: [12, 8], fov: 48, follow: 8 } },
  'golf-putt': { sport: 'golf', seed: 1, natural: true, events: ['g-putt-short'], before: 3, seconds: 6, hud: false, rig: { focus: 'ball', behind: true, az: [152, 178], el: [10, 16], dist: [4.6, 3.6], fov: 46, lift: 0.4 } },
  'golf-cervi': { sport: 'golf', seed: 1, natural: true, events: ['g-cervi'], before: 1.5, seconds: 5, hud: false, rig: { focus: 'animal', species: 'deer', az: [-30, 30], el: [8, 14], dist: [9, 7], fov: 40, free: true } },
  'golf-phone': { sport: 'golf', seed: 2, natural: true, events: ['g-drive'], before: 8, seconds: 9.5, view: 'wide', pilot: true, grip: 3, rig: { focus: 'ball', behind: true, az: [24, -16], el: [12, 26], dist: [7, 14], fov: 46, follow: 8 } },
  // ---------------------------------------------------------------- cycling (always flown with the drone)
  'ciclismo-volata': { sport: 'ciclismo', seed: 3, natural: true, events: ['c-volata'], toFinish: 430, before: 4, seconds: 8, hud: false, rig: { focus: 'peloton', behind: true, az: [25, -20, -60], el: [5, 12], dist: [9, 7], fov: [34, 44], follow: 14 } },
  'ciclismo-curva': { sport: 'ciclismo', seed: 2, natural: true, events: ['c-curva'], before: 3.5, seconds: 7.5, pilot: true, grip: 3, rig: { focus: 'peloton', behind: true, az: [160, 120], el: [22, 16], dist: [13, 9], fov: 48, follow: 12 } },
  'ciclismo-caduta': { sport: 'ciclismo', seed: 4, natural: true, events: ['c-caduta'], before: 2.2, seconds: 5.5, hud: false, rig: { focus: 'peloton', behind: true, az: [150, 100], el: [14, 9], dist: [8, 6], fov: 46, follow: 12 } },
  'ciclismo-aquila': { sport: 'ciclismo', seed: 1, params: { rare: '' }, events: ['c-aquila'], before: 2, seconds: 8, hud: false, rig: { focus: 'animal', species: 'eagle', az: [-40, 30], el: [-14, -4], dist: [6, 5], fov: 40, free: true, follow: 60 } },
  'ciclismo-cervi': { sport: 'ciclismo', seed: 1, params: { rare: '' }, events: ['c-aquila'], before: 2, seconds: 8, hud: false, rig: { focus: 'animal', species: 'deer', az: [-40, 30], el: [-12, -4], dist: [9, 7], fov: 46, free: true } },
  'ciclismo-montagna': { sport: 'ciclismo', seed: 2, params: { route: 'montagna' }, natural: true, at: 24, seconds: 7, hud: false, rig: { focus: 'peloton', behind: true, az: [200, 140], el: [24, 14], dist: [24, 12], fov: 48, follow: 12 } },
  // ---------------------------------------------------------------- secret moments in the stands
  'ufo': { sport: 'calcio', seed: 3, secret: 's-ufo', before: 2.6, seconds: 6, hud: false, rig: { focus: 'secret', facing: true, az: [26, -18], el: [-4, -14], dist: [10, 11], lift: [1.5, 4], fov: [44, 52], free: true } },
  'ufo-wide': { sport: 'calcio', seed: 3, secret: 's-ufo', before: 3.6, seconds: 7, hud: false, rig: { focus: 'secret', facing: true, az: [-10, 16], el: [2, -4], dist: [24, 19], lift: [3, 6], fov: 46, free: true } },
  'ufo-play': { sport: 'calcio', seed: 3, secret: 's-ufo', before: 4, seconds: 9, wide: 1.6 },
  'bacio': { sport: 'calcio', seed: 2, secret: 's-kiss', before: 1.4, seconds: 5.5, hud: false, rig: { focus: 'secret', facing: true, az: [-14, 10], el: [4, 8], dist: [3.2, 2.5], fov: 38, free: true } },
  'bacio-play': { sport: 'calcio', seed: 2, secret: 's-kiss', before: 2.5, seconds: 8 },
  'proposta': { sport: 'basket', seed: 3, secret: 's-proposal', before: 3, seconds: 7.5, hud: false, rig: { focus: 'secret', facing: true, az: [35, 5], el: [34, 26], dist: [4.6, 3.6], fov: 42, free: true } },
  'costume': { sport: 'calcio', seed: 4, secret: 's-costume', before: 1, seconds: 5, hud: false, rig: { focus: 'secret', facing: true, az: [-20, 20], el: 5, dist: [3.2, 2.6], fov: 40, free: true } },
  'ballerino': { sport: 'calcio', seed: 1, secret: 's-dancer', before: 2.5, seconds: 6, hud: false, rig: { focus: 'secret', facing: true, az: [-25, 25], el: 6, dist: [3.6, 2.8], fov: 40, free: true } },
  'dormiglione': { sport: 'basket', seed: 3, secret: 's-sleeper', before: 4, seconds: 6.5, hud: false, rig: { focus: 'secret', facing: true, az: [20, -10], el: 6, dist: [3.2, 2.4], fov: 38, free: true } },
  'capitombolo': { sport: 'basket', seed: 4, secret: 's-trip', before: 2.5, seconds: 6, hud: false, rig: { focus: 'secret', facing: true, az: [-14, 14], el: [20, 15], dist: [4.6, 3.6], fov: 44, free: true } },
  'gabbiano': { sport: 'calcio', seed: 3, secret: 's-gull', before: 2.5, seconds: 6, hud: false, rig: { focus: 'secret', facing: true, az: [-18, 18], el: 4, dist: [3, 2.4], fov: 40, lift: 0.3, free: true } },
  'cane': { sport: 'calcio', seed: 2, secret: 's-dog', before: 3.5, seconds: 8, hud: false, rig: { focus: 'animal', facing: true, az: [-20, 15], el: 20, dist: [5, 4], fov: 46, free: true, follow: 5 } },
  // ---------------------------------------------------------------- menus
  'menu-sport': { sport: 'calcio', seed: 1, view: 'menu', hud: false, css: MENU, seconds: 6, ui: [] },
  'carriera': { sport: 'calcio', seed: 1, view: 'menu', hud: false, css: MENU, seconds: 10, career: DEMO, ui: [{ t: 0.8, tap: '#career-btn' }, { t: 3.4, tap: '#career [data-tab=shop]' }, { t: 4.2, scroll: '.cr-body', by: 420, dur: 2.2 }, { t: 7.4, tap: '#career [data-tab=channel]' }] },
  'lingue': { sport: 'calcio', seed: 1, view: 'menu', hud: false, css: MENU, seconds: 3, lang: 'it', ui: [] },
};
