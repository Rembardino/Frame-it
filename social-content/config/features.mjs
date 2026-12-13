/**
 * Inventory of what the released game really contains (checked in the code of config/factory.json "gameRef").
 * ids   = identifiers in the game's own tables (events, secret moments, shop); analyze-game checks that they exist
 * shots = recordings of config/shots.mjs that show it
 * rate  = [originality, visual impact, interest, engagement, ease of demo, value for the player, promotional potential], 1 to 5.
 *         Judgement of the person (or model) who wrote the inventory, not a measurement: correct it when the analytics say otherwise.
 */
const f = (name, what, rate, shots, ids = [], where = '') => ({ name, what, rate, shots, ids, where });

export const FEATURES = [
  // ---------------------------------------------------------------- the idea
  f('Camera mode', 'You are the camera operator, not the player: drag to aim, pinch or double tap to zoom, follow the action.', [5, 4, 5, 4, 5, 5, 5], ['calcio-phone', 'calcio-gol'], [], 'src/camera/cameraController.ts'),
  f('Shot rating', 'Every moment gets 1 to 5 stars and a score up to 100 from coverage, shot size, composition, smoothness and timing.', [5, 3, 4, 5, 5, 5, 5], ['calcio-gol', 'calcio-gol-miss'], [], 'src/scoring'),
  f('The director’s hints', 'The director warns you before something happens. He gets the side right 85% of the time.', [5, 3, 5, 5, 3, 4, 5], ['calcio-gol', 'basket-phone'], [], 'src/director/voice.ts'),
  f('Orders with a bonus', 'The director orders a shot: carry it out and earn 300 points. One order in five arrives at the worst moment.', [5, 3, 4, 5, 3, 4, 4], ['basket-phone', 'basket-schiacciata-play'], [], 'src/director/voice.ts'),
  f('Two moments at once', 'A distraction can start together with the main action: you choose which one to film.', [4, 3, 4, 5, 3, 4, 4], ['calcio-fallo', 'calcio-gol'], [], 'src/events/director.ts'),
  f('Assisted mode', 'A frame on the picture shows the perfect shot while you learn.', [3, 3, 3, 3, 5, 5, 3], ['calcio-phone-assist'], [], 'src/ui/assistFrame.ts'),
  f('Instant replay', 'Shots with four stars or more come back in slow motion, with a lower third, like on TV.', [3, 5, 4, 3, 4, 3, 4], ['calcio-replay'], [], 'src/recorder'),
  f('Album of rare clips', 'Rare moments that you catch are kept in an album.', [3, 2, 3, 4, 2, 4, 3], ['calcio-stella'], [], 'src/ui/album.ts'),
  f('Gyroscope aiming', 'Aim by moving the phone, as if it were the camera.', [4, 2, 4, 3, 1, 4, 3], ['calcio-phone'], [], 'src/camera/gyroscope.ts'),
  f('Camera practice', 'A training ground to learn pan, zoom and follow.', [2, 2, 2, 2, 3, 4, 2], ['calcio-phone-assist'], [], 'src/tutorial'),
  f('Five languages', 'English, Italian, Spanish, French and German.', [1, 1, 2, 3, 4, 4, 2], ['lingue', 'menu-sport'], [], 'src/i18n'),
  // ---------------------------------------------------------------- drone
  f('Drone', 'Take off during a match and fly with two sticks, like a real remote. The battery is limited.', [4, 5, 5, 4, 5, 4, 5], ['calcio-drone', 'basket-drone', 'tennis-drone'], ['drone', 'battery'], 'src/camera/drone.ts'),
  f('Golf from the air', 'Golf is filmed only by drone: the ball flies over 200 metres and you chase it.', [5, 5, 4, 4, 5, 4, 5], ['golf-drive', 'golf-phone'], ['g-drive', 'g-tee3'], 'src/sim/sports/golf.ts'),
  f('Cycling from the air', 'The last two kilometres of a stage, filmed by drone above the riders.', [5, 5, 4, 3, 5, 4, 4], ['ciclismo-curva', 'ciclismo-volata'], ['c-volata', 'c-curva', 'c-scatto'], 'src/sim/sports/cycling.ts'),
  f('Mountain stage', 'A cycling route that climbs through the mountains.', [3, 5, 3, 3, 4, 3, 4], ['ciclismo-montagna'], ['c-gpm'], 'src/sim/sports/cyclingRoute.ts'),
  // ---------------------------------------------------------------- sports
  f('Football', 'Seven a side: counter-attacks, saves, long shots, fouls.', [2, 4, 4, 4, 5, 4, 4], ['calcio-gol', 'calcio-gol-low', 'calcio-fallo'], ['contropiede', 'tiro-parato', 'tiro-distanza', 'fallo']),
  f('Penalties', 'One kick, one keeper, one chance to frame both.', [2, 4, 4, 4, 5, 3, 4], ['calcio-rigore'], ['rigore']),
  f('Free kicks and corners', 'Set pieces: wall, run-up, flight of the ball.', [2, 4, 3, 3, 5, 3, 3], ['calcio-punizione', 'calcio-angolo'], ['punizione', 'angolo']),
  f('Basketball', 'Five against five: fast breaks, dunks, threes, free throws.', [2, 5, 4, 4, 5, 4, 4], ['basket-schiacciata', 'basket-tripla', 'basket-liberi'], ['b-contropiede', 'b-tripla', 'b-liberi-2', 'b-schiacciata']),
  f('Boxing', 'Ringside camera: jabs, hooks, uppercuts, knockdowns.', [3, 5, 4, 4, 5, 4, 5], ['boxe-knockdown', 'boxe-montante', 'boxe-phone'], ['x-jab', 'x-hook', 'x-uppercut', 'x-knockdown']),
  f('Tennis', 'Aces, cross-court shots, volleys and smashes with a tiny ball to follow.', [2, 4, 3, 4, 5, 4, 4], ['tennis-ace', 'tennis-smash', 'tennis-play'], ['t-ace', 't-smash', 't-rovescio']),
  f('Volleyball', 'Spikes, blocks and quick sets above the net.', [3, 4, 3, 3, 5, 4, 4], ['pallavolo-schiacciata', 'pallavolo-muro', 'pallavolo-play'], ['v-spike', 'v-block', 'v-ace']),
  f('Seven sports', 'Football, basketball, tennis, volleyball, boxing, golf and cycling in one game.', [4, 5, 5, 5, 5, 5, 5], ['menu-sport', 'ciclismo-volata', 'tennis-ace'], []),
  // ---------------------------------------------------------------- things nobody expects
  f('UFO abduction', 'During any match a flying saucer may take a fan away.', [5, 5, 5, 5, 5, 3, 5], ['ufo', 'ufo-wide', 'ufo-play'], ['s-ufo'], 'src/events/secrets.ts'),
  f('Secret moments', 'Eleven small stories in the stands, never announced. Catch one from close up and the clip goes viral.', [5, 4, 5, 5, 4, 4, 5], ['gabbiano', 'costume', 'ballerino', 'dormiglione'], ['s-gull', 's-costume', 's-dancer', 's-sleeper'], 'src/events/secrets.ts'),
  f('Kiss cam', 'Find the couple, zoom in, and they kiss on live TV.', [5, 4, 5, 5, 5, 3, 5], ['bacio', 'bacio-play'], ['s-couple', 's-kiss'], 'src/events/secrets.ts'),
  f('Wedding proposal', 'Somebody kneels in the stands. Will you be filming?', [5, 3, 5, 5, 4, 3, 5], ['proposta'], ['s-proposal'], 'src/events/secrets.ts'),
  f('Seagull and runaway dog', 'A seagull lands on a fan’s head, a dog runs away through the stands.', [5, 4, 4, 4, 5, 2, 4], ['gabbiano', 'cane'], ['s-gull', 's-dog'], 'src/events/secrets.ts'),
  f('Pitch invasion', 'A fan runs on the pitch, chased by the stewards.', [4, 4, 5, 5, 5, 3, 5], ['calcio-invasione'], ['invasione'], 'src/events/library.ts'),
  f('Ring invader', 'A fan climbs into the boxing ring and the boxer sends him home.', [5, 5, 5, 5, 5, 3, 5], ['boxe-invasione'], ['x-invasione'], 'src/events/racketAndRing.ts'),
  f('Shooting star', 'A rare event above the stadium. After a good shot it is worth three times the points.', [4, 4, 4, 4, 4, 4, 4], ['calcio-stella'], ['stella'], 'src/events/library.ts'),
  f('Hole in one', 'A rare event of golf: the tee shot goes straight in.', [3, 5, 4, 4, 5, 4, 5], ['golf-ace'], ['g-ace'], 'src/events/golf.ts'),
  f('Golf hazards', 'Balls in the water, in the bunker, against a tree.', [2, 4, 3, 4, 5, 2, 4], ['golf-acqua'], ['g-drive-water', 'g-drive-bunker', 'g-drive-tree'], 'src/events/golf.ts'),
  f('Wildlife', 'Deer, hares, ducks, flocks of birds, cows and an eagle cross the golf course and the race.', [4, 5, 4, 4, 5, 2, 4], ['golf-cervi', 'ciclismo-cervi', 'ciclismo-aquila'], ['g-cervi', 'g-lepri', 'g-anatre', 'c-cervi', 'c-aquila', 'c-mucche'], 'src/sim/fauna.ts'),
  f('Crashes in the race', 'Falls, punctures and escapes: the race can change in one second.', [3, 4, 4, 4, 4, 2, 3], ['ciclismo-caduta'], ['c-caduta', 'c-foratura'], 'src/events/cycling.ts'),
  // ---------------------------------------------------------------- career
  f('Career', 'Start with football jobs, earn money, buy the passes of the other sports.', [4, 2, 4, 4, 4, 5, 4], ['carriera'], ['pass-basket', 'pass-tennis', 'pass-boxe', 'pass-pallavolo', 'pass-ciclismo'], 'src/career/career.ts'),
  f('FrameTube channel', 'Publish up to three clips per match on your in-game channel, get views, subscribers and money.', [5, 2, 4, 5, 4, 5, 5], ['carriera'], [], 'src/career/career.ts'),
  f('Equipment shop', 'Directional microphone, motorised head, zoom lens, stabiliser, drone, batteries and one gadget per sport.', [4, 2, 3, 3, 4, 5, 3], ['carriera'], ['mic', 'track', 'lens', 'steady', 'drone', 'gear-calcio'], 'src/career/career.ts'),
];
