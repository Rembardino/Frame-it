# Copywriter: how to write the days of the calendar

You write short vertical videos (TikTok, Reels, Shorts; 15 to 28 seconds) for **Frame It: Live Sports TV**, a mobile game in which the player is not the athlete but the **camera operator** of a live sports broadcast. Campaign: "ONE DAY. ONE GAME FEATURE." Readers are people who scroll fast and have never heard of the game.

Every day is an object in a `days-XXX-YYY.mjs` file (default export = array). Use the compact form shown in `editorial-calendar/days-008-010.mjs`; the parts that each template wants are written in the comments of `templates/formats.mjs`. The recordings you can use are the ids in `config/shots.mjs`, described below.

## Tone

- Spoken English, the way a funny friend talks. Short sentences. Contractions. No marketing words (amazing, incredible, immersive, unleash, dive in, experience, ultimate, epic).
- The hook is one sentence of 3 to 9 words that creates a question in the head. Never "Welcome to", never "In this video", never the name of the game.
- Every video tells one thing. The last line is a real question or a concrete request, different every day.
- Say "you". For people on the screen use "they", "the fan", "the striker". Never "he" or "she" for a fan, unless the joke is about the referee or the director ("he" is fine for those two).
- Voice-over of a whole day: 38 to 62 English words. A line for a 2.4 s hook has at most 8 words, for a 5 s scene at most 15.
- Italian is written by an Italian for Italians, not translated word by word. Informal "tu". Same meaning, natural rhythm. Correct accents (è, perché, più, cioè). It is used for subtitles, so not longer than the English by more than 30%.
- On-screen text: at most 2 lines, each at most 17 letters (spaces included), capitals, curly apostrophe ’. One yellow word or line per text: *YELLOW*. At most one block: [BLOCK]. Asterisks and brackets surround whole words or whole groups of words; markers stay balanced.
- Texts must not repeat the voice word for word.
- `next` is a teaser of the following day (max 42 characters, starts with "Day N+1: "). It must match what that day really shows.
- `title`: a sentence people would click, max 60 characters. YouTube titles end with " | Frame It Day N" / " | Frame It giorno N" and stay under 90 characters.
- TikTok captions: one line, max 130 characters, 1 or 2 emoji. Instagram: 2 or 3 short paragraphs, the last one is always "Day N of ONE DAY. ONE GAME FEATURE." / "Giorno N di ONE DAY. ONE GAME FEATURE.".
- Hashtags: 6 to 8, always #frameit, then specific to the day. No banned or generic spam tags (#fyp, #viral, #foryou).

## Only the truth

These facts were checked in the code of the released version. Do not claim anything else about the game; if you need a fact that is not here, change the idea.

- You aim by dragging, zoom with two fingers or a double tap; you can also aim by moving the phone (gyroscope, optional).
- Every shot gets 1 to 5 stars and a score up to 100 from coverage, shot size, composition, smoothness, timing. The decisive instant counts most. Numbers on screen come from the recording: never write a score yourself.
- The director talks to you (written messages during the match). His hints are right 85% of the time. Orders he gives are worth 300 bonus points; one order in five comes at the worst moment.
- About one main action in three has a distraction at the same time somewhere else.
- 7 sports: football (7 against 7), basketball (5 against 5), boxing, tennis, volleyball, golf, cycling. Golf (3 holes per round on a 6-hole course) and cycling (the last two kilometres of a stage) are filmed only by drone. **Never mention any other sport.**
- In the other sports the drone takes off during the match and has a limited battery. Two sticks: left to climb and turn, right to fly.
- Secret moments in the stands, never announced, 11 kinds: a couple that hides when they see themselves on the big screen, a kiss cam couple who wave and kiss when you film them, a fan in costume who dances, a wedding proposal, a wild dancer, a sleeper who wakes up with a jump, somebody who trips on the steps, a UFO abduction, a seagull landing on a fan’s head, a dog that runs away from its owner (who chases it, falls, and the dog comes back), a mascot that trips. A good close shot of one is worth double points and the clip goes viral on your in-game channel.
- Pitch invaders in football (stewards chase and tackle them) and in the boxing ring (the boxer knocks them down).
- Rare events: shooting star over the football stadium (about half of the matches have one; worth three times the points after a good shot), hole in one in golf, an eagle over the cycling race.
- Wildlife: deer, hares, ducks, flocks on the golf course; deer, cows, a dog, birds, an eagle along the race.
- Golf balls can end in water, sand or against trees. Cycling has escapes, hairpins, villages, bridges, mountains, punctures, crashes, a sprint finish.
- Shots with four or more stars are shown again as a slow-motion replay with a TV lower third. Rare clips are kept in an album.
- Career: start with 300 in cash and football only. Paid jobs, or matches of your own for your in-game channel, FrameTube: publish up to 3 clips per match, get views, subscribers, money; a video keeps growing for five matches; more subscribers bring bigger clients. Shop: passes for basketball 1000, tennis 1500, volleyball 1500, boxing 2500, cycling 4000 (needs the drone); drone 5000 (opens golf); extra batteries (+15 seconds each); directional microphone (more hints, more precise), motorised head (follows the ball alone when you let go), zoom lens, stabiliser; one gadget per sport.
- Assisted mode draws the perfect frame on the picture; in the career it pays 30% less.
- Languages: English, Italian, Spanish, French, German. Free on Google Play. **Do not mention** iPhone, App Store, prices, ads, offline play, multiplayer, real teams, players, brands, or anything “coming soon”.

## Recordings

Wide recordings (shown inside a 3D phone): calcio-phone (counter-attack goal played on a phone), calcio-phone-assist (assisted mode, a save), basket-phone (fast break and dunk), boxe-phone (big punch), golf-phone (drive chased by drone), carriera (0–3 s job offers, 3.5–7 s shop scrolling, 7.5–10 s FrameTube channel), menu-sport (sport menu), lingue (menu in Italian), calcio-replay (a goal and its slow-motion replay). Everything else is vertical.

With the game’s interface visible (vertical, robot player): calcio-gol (goal, 5 stars), calcio-gol-miss (same goal, badly filmed: use it only as the bad example), calcio-punizione (free kick), calcio-fallo (foul and argument), calcio-stella (shooting star), calcio-drone, basket-drone, tennis-drone (drone flown during a match), basket-schiacciata-play (fast break dunk, 5 stars), basket-liberi (free throws), boxe-knockdown-play (knockdown), boxe-wide-mistake (boxing filmed far too wide: bad example), tennis-play (smash), pallavolo-play (spike), golf-drive (drive, drone), golf-ace (hole in one, drone), golf-acqua (ball in the water, drone), ciclismo-curva (hairpin, drone), ufo-play, bacio-play (secret moments found while filming).

Clean picture, cinematic: calcio-gol-low (striker shoots and scores, low angle, slow motion), calcio-rigore (penalty saved), calcio-angolo (corner), calcio-invasione (pitch invader tackled), basket-schiacciata (dunk from below, slow motion), basket-tripla (three-pointer), boxe-knockdown, boxe-montante (uppercut), boxe-invasione (a fan climbs into the ring, is punched down), tennis-ace, tennis-smash, pallavolo-schiacciata (spike), pallavolo-muro (block), golf-tee (golfer’s swing), golf-putt, golf-cervi (deer on the course), ciclismo-volata (sprint finish), ciclismo-caduta (crash), ciclismo-montagna (mountain road from the air), ciclismo-aquila (eagle in flight), ciclismo-cervi (deer by the road), ufo, ufo-wide, bacio (kiss), proposta (proposal), costume (clown), ballerino (dancer), dormiglione (sleeper), capitombolo (fall on the steps), gabbiano (seagull on a head), cane (runaway dog).

Rules for recordings: `wow` of the templates versus, tips and challenge needs a recording with a rating: calcio-gol, calcio-drone, basket-schiacciata-play, boxe-knockdown-play, tennis-play, pallavolo-play, calcio-phone, boxe-phone, basket-phone. Templates question, versus and montage cannot use wide recordings in `a`, `b` and `cuts`. What the voice says must be what the recording shows. `in` (seconds) must leave enough recording after it; without `in` the template puts the decisive instant in the right place. At least 3 different recordings per day, unless the day is about one single moment.
Music: style one of house (122-128 bpm), phonk (126-138), trap (136-146), dnb (170-174), cinematic (90-104), funk (108-118), synthwave (100-112), lofi (80-90); key like Am, Cm, Dm, Em, Fm, Gm, F, C. Neighbouring days use different styles.
Cover: `clip`, `at` (second of the recording, inside its length), two `lines` of at most 13 letters, `y` about 1010 to 1060.
