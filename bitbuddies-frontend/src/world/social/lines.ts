// Speech bubbles for office breaks, with slots for names, projects, scores and stakes.
import type { TraitId } from './persona';
import { tr } from '../../../../shared/i18n';

export type Pool = readonly string[];

export const INVITE = {
  tv: [tr("There's room on the sofa. 📺"), tr("I'll take the seat nearest the popcorn. 🍿"), tr("Save my spot. I'm on my way."), tr("Let's see what the lounge screen has for us.")],
  football: [tr("First whistle in a minute. Grab a seat. ⚽"), tr("I'm taking my break with the match on."), tr("Same sofa, different scarves. The match is on. ⚽")],
  soapOpera: [tr("The lounge has its daily dose of drama. 📺"), tr("Shall we find out who walks through that door?")],
  cartoons: [tr("The lounge screen just went bright and bouncy."), tr("I can spare a few minutes for a cartoon.")],
  videogame: [tr("The second controller is free. 🎮"), tr("I left my best lap on the console. 🎮"), tr("Let's swap controllers after the first round.")],
  arcade: [tr("The cabinet lights are calling. 👾"), tr("There's room for my initials on that scoreboard. 👾"), tr("One credit before we head back?")],
  pingpong: [tr("The table's free and I've got both paddles. 🏓"), tr("A few serves before we get back?"), tr("I'll take the far side of the table.")],
  pingpongRival: [tr("I practised a serve just for you."), tr("Let's settle it on the other side of the net. 🏓")],
  kitchen: [tr("There's a fresh pot in the kitchen. ☕"), tr("I'm stepping away from my desk for a cup. ☕"), tr("I'll meet you by the mugs.")],
  kitchenGossip: [tr("I heard something by the lift. 👀"), tr("I’ll tell you once we’re past the hallway.")],
  talk: [tr("Want to share my corner for a minute?"), tr("Hey, {name}!"), tr("I've got a minute before the next task."), tr("Hey, {name}! What's up?")],
  meeting: [tr("Got two minutes to compare notes?")],
  board: [tr("Come over to the board. I've got an idea.")],
  review: [tr("Want to see how it turned out?")],
  rps: [tr("Rock-paper-scissors for {v}?"), tr("I bet {v} on this round!"), tr("Rock, paper, scissors? For {v}!")],
  rpsHonor: [tr("Winner gets to pick the next break spot."), tr("Three gestures, no coins on the table.")],
  mirror: [tr("I'm ducking into the washroom before the call."), tr("Is there a free spot at the mirror? ✨")],
} satisfies Record<string, Pool>;

export const PLANNING = {
  meeting: [
    [tr("What goes first on the list?"), tr("The task that's holding up the others."), tr("Agreed. Let's start there."), tr("Great, we can still make it to coffee.")],
    [tr("We've only got one thing on the agenda, right?"), tr("Yep. This could've been an email."), tr("And let these chairs go to waste?"), tr("Right, coffee break it is.")],
  ],
  board: [
    [tr("What if we connected these two ideas?"), tr("With an arrow? That'll make it clear."), tr("Nice. That's what the sketch was missing.")],
    [tr("Picture three columns here on the board."), tr("To do, in progress, and done?"), tr("Exactly. With room for doodles!")],
  ],
} satisfies Record<'meeting' | 'board', readonly Pool[]>;

export const REVIEW = {
  show: tr("I'll show you the delivery on the screen."),
  compare: tr("Go back to the previous one for a second."),
  look: tr("Let me take a closer look."),
  closeup: tr("Come closer and look at this detail."),
};

export const REVIEW_TV = {
  invite: tr("Want to watch a little TV?"),
  on: tr("I'll turn on the TV."),
  off: tr("I'll turn off the TV."),
  dance: [tr("Look, they're dancing."), tr("They got that step in sync."), tr("I liked that change of feet.")],
  wave: [tr("Look, they're waving."), tr("I almost waved back."), tr("I actually waved.")],
};

export const ACCEPT: Pool = [tr("I know a shortcut through the office."), tr("First stop, the corridor."), tr("Put me on the list. 🤝"), tr("Right now!"), tr("Oh yeah!"), tr("You bet!"), tr("Sure thing!")];
export const ACCEPT_BET: Pool = [tr("Put me on the list. 🤝"), tr("Get your wallet ready!"), tr("You're gonna lose!"), tr("Deal!")];
export const ACCEPT_BROKE: Pool = [tr("Zero coins here. I've still got three moves. 😅"), tr("My wallet's empty. I'll play for the next turn.")];
export const ACCEPT_SLEEPY: Pool = [tr("I heard a chair move. Is it my turn? 😴"), tr("Okay, I'm back on my feet."), tr("I was counting ceiling tiles. What did I miss?")];
export const ACCEPT_SHELL: Pool = [tr("The build can get on without me for a bit. ⏳"), tr("The cursor's busy. I'm not. ⏳"), tr("The terminal will have an answer when I get back.")];
export const ACCEPT_STINGY: Pool = [tr("A bet? Just a few coins."), tr("Low stakes, okay?")];

export const TV = {
  football: {
    goal: ['GOOOL! ⚽', tr("GOAL!!"), tr("WHAT A GOAL! ⚽"), tr("What a screamer!")],
    miss: ['Uuuuh! 😱', tr("Off the post!"), tr("So close!"), tr("Everyone on this sofa had already stood up.")],
    against: [tr("That one took the noise right out of this sofa."), tr("Rough times…"), tr("Wake up, defense!"), tr("I need to see the replay before I talk.")],
    talk: [tr("The whole sofa saw that differently."), tr("What a play!"), tr("The keeper owns every inch of that box."), tr("Come on, team!"), tr("I thought that challenge crossed the line."), tr("That passing move deserves the whole sofa's attention.")],
  },
  soapOpera: {
    twist: [tr("The whole room went quiet for that! 😱"), tr("I knew it!"), tr("What a twist!"), tr("No way!!")],
    love: [tr("These two! 😍"), 'Finalmente! 😍', tr("So romantic…")],
    talk: [tr("Shhh, it's starting!"), tr("Don't cry… 😭"), tr("Every time that door opens, someone makes a bad choice."), tr("Next time I'm sitting where I can see the subtitles.")],
  },
  cartoons: {
    funny: ['KKKKK 😂', tr("Hahaha!"), tr("So good 😂"), tr("That tiny walk cycle is doing all the work.")],
    talk: [tr("I remember that tune from Saturday mornings."), tr("A classic!"), tr("Pause on that frame. That's a sticker. 😂")],
  },
  end: [tr("Too good!"), tr("More tomorrow 📺"), tr("That last scene earned the good seat."), tr("That earned its spot in my break.")],
} as const;

export const GAME = {
  trash: [tr("There's a gap on the inside. 🏎️"), tr("My turn arrived a pixel late."), 'Combo! 💥', tr("That doesn't count!"), tr("Too easy 😎"), tr("Just warming up…"), tr("I can still see the finish line."), tr("Watch the next corner.")],
  round: [tr("The scoreboard can keep my initials for a bit. 🏆"), tr("One-nothing!"), tr("Take that!")],
  cheer: [tr("Go, {name}!"), tr("Whoooa!"), tr("What a play!"), tr("Now, before the next tile!")],
};

export const PINGPONG = {
  point: [tr("Point! 🏓"), tr("Take that!"), tr("The corner of the table did me a favour."), tr("Smash!"), tr("I'll see whether that spin comes back.")],
  cheer: [tr("Nice!"), tr("Go, {name}!"), tr("Whoooa!"), tr("What a shot!")],
  final: [tr("The table finishes {a}–{b}. 🏆"), tr("Mark {a}–{b} on the board. 🏆")],
};

export const RPS = {
  count: [tr("Rock…"), tr("Paper…"), tr("Scissors!")],
  tie: [tr("Same move on both sides. Let's reset."), tr("Did we just mirror each other? 😂"), tr("Again!")],
  win: [tr("I won!"), tr("It's my day!"), tr("Hand over the coins!"), tr("Easy peasy 😎"), tr("Knew it!")],
  winHonor: [tr("I won! 😎"), tr("Knew it!"), tr("It's my day!")],
  lose: [tr("That didn't count!"), tr("That throw made the difference."), tr("My money… 😭"), tr("Yeah, yeah…"), tr("My hand changed its mind halfway down.")],
  rematch: [tr("Rematch!"), tr("Leave some space on the board for another round."), tr("Switch sides before the next throw.")],
  stalemate: [tr("Forget it 😅"), tr("A tie, then.")],
  watch: ['LOL', tr("Whoa!"), tr("Yikes!"), tr("Pay up!")],
};

export const MIRROR = {
  solo: ['Arrasei ✨', tr("That's a good look for a pixelated day. 😎"), tr("That last pixel sits just right. ✅"), tr("Look approved ✨"), tr("One more pixel and this fringe will sit right."), tr("The webcam can come on now. ✨")],
  lipstick: [tr("One quick touch of color. 💄"), tr("Now we're talking 💋")],
  duo: [tr("I need a second opinion on this fringe."), tr("Looks great!"), tr("How do I look?"), tr("You're killing it!")],
};

export const CHAT = {
  fofoca: [tr("{name} left a note on the board. Did you spot it? 👀"), tr("The sign on {room} changed this morning."), tr("I saw {name} walk past the same door three times."), tr("Someone left an empty pizza box by the lift. 🍕"), tr("Have you seen {name}'s tell before a throw?")],
  work: [tr("The build log fits on one screen for once. 😎"), tr("I left a breadcrumb in the logs for {room}."), tr("The deploy can wait until I've finished my coffee."), tr("The lockfile has a longer memory than I do."), tr("The check finished and the board is clear. ✅"), tr("I put the review on the board. It can wait there."), tr("My best change today was an empty folder."), tr("{room} has one less thing to explain tomorrow.")],
  cafeina: [tr("This cup might keep the lights on by itself."), tr("This mug has seen more action than my keyboard. ☕"), tr("My mug is the only thing with a warm cache. ☕")],
  piadas: [tr("I put the bug next to the window. It still won't leave. 😂"), tr("I put my bug on the board. Now it has a desk. 🐛"), tr("The lift says ground floor. My array says zero."), tr("I have three drafts called ready. Which one goes out?"), tr("I chased a bug across the corridor. It works in another room now.")],
  esporte: [tr("I missed the score while I was at the coffee machine. ⚽"), tr("I could do a lap of the garden before we sit down.")],
  series: [tr("The lounge went completely quiet for the last scene. 📺"), tr("Let's leave that episode off the office board.")],
  games: [tr("The credits rolled just as I was about to give up. 🎮"), tr("I've saved a spot in tonight's lobby.")],
  leitura: [tr("I left a bookmark between two good pages. 📚"), tr("The bookmark is back on my desk.")],
  calma: [tr("Let's take the long way back to our desks."), tr("The next tile is all we need for now.")],
  apostas: [tr("I've got two coins and a plan for the next round. 🎲"), tr("I've saved these coins for the good seat. 🍀")],
  economia: [tr("Saving up coins for vacation."), tr("I count the coins, not the refills.")],
  generic: [tr("Where would you go without a to-do list?"), tr("My calendar could use a blank square."), tr("What a day, huh"), tr("I keep meeting my next task in the hallway.")],
  react: ['LOL', tr("Seriously?!"), tr("Okay, that wasn't on my list. 😮"), tr("True!"), tr("Hahaha"), tr("Tell me about it…"), '👀', tr("Yep"), tr("No way!"), tr("Meet you at the next tile.")],
  laugh: ['LOL', tr("Hahaha!"), '😂😂😂'],
};

/** A work signal interrupts the break. */
export const CALLED: Pool = [tr("There's a new task at my desk. 🏃"), tr("My pause ends here. Back to my desk."), tr("Keep my seat for the next break."), tr("That one's for me. Catch you later.")];
export const SHELL_DONE: Pool = [tr("There's a fresh line in my terminal. Back in a bit. 🏃"), tr("My desk needs me. The build is ready.")];

/** Topics favoured by particular personalities. */
export const TRAIT_TOPICS: Partial<Record<TraitId, keyof typeof CHAT>> = {
  fofoca: 'fofoca',
  cafeina: 'cafeina',
  piadas: 'piadas',
  esporte: 'esporte',
  series: 'series',
  games: 'games',
  leitura: 'leitura',
  calma: 'calma',
  apostas: 'apostas',
  economia: 'economia',
};

/** Clock remarks use the scene clock. The weekday cues take precedence over the generic ones. */
export function timeLine(d: Date): string | null {
  const day = d.getDay();
  const h = d.getHours();
  if (day === 5 && h >= 12) return tr("Friday's last stretch. One more good handoff. 🎉");
  if (day === 1 && h < 12) return tr("Monday has a whole blank board for us.");
  if (h >= 6 && h < 10) return tr("Good morning! ☀️");
  if (h >= 11 && h < 14) return tr("Are we calling it lunch before the next task? 🍽️");
  if (h >= 20 || h < 5) return tr("At this hour, even the corridor sounds different. 🌙");
  return null;
}

export interface LineVars {
  name?: string;
  room?: string;
  v?: number | string;
  a?: number | string;
  b?: number | string;
}

type Slot = readonly [key: keyof LineVars, suffix: string];
type Caption = { prefix: string; slots: Slot[] };
const captions = new Map<string, Caption>();

function captionFor(source: string): Caption {
  const cached = captions.get(source);
  if (cached) return cached;
  const [prefix, ...fields] = source.split(/\{(name|room|v|a|b)\}/);
  const slots: Slot[] = [];
  for (let index = 0; index < fields.length; index += 2) {
    slots.push([fields[index] as keyof LineVars, fields[index + 1]]);
  }
  const caption = { prefix, slots };
  if (captions.size < 512) captions.set(source, caption);
  return caption;
}

/** Render a localized caption only when every required field is available. */
export function fill(source: string, vars: LineVars): string | null {
  const { prefix, slots } = captionFor(source);
  let spoken = prefix;
  for (const [field, suffix] of slots) {
    const value = vars[field];
    if (value === undefined || value === '') return null;
    spoken += String(value) + suffix;
  }
  return spoken;
}

/** One draw sets where to start reading. Repeat the last caption only if it is the only one that fits. */
export function pick(pool: Pool, draw: () => number, vars: LineVars = {}, avoid?: string | null): string {
  const position = Math.floor(draw() * pool.length) % pool.length;
  let repetition: string | undefined;
  for (let i = 0, index = position; i < pool.length; i++, index = (index + 1) % pool.length) {
    const spoken = fill(pool[index], vars);
    if (spoken === avoid && spoken !== null) repetition = spoken;
    else if (spoken !== null) return spoken;
  }
  return repetition ?? pool.find(source => !/\{\w+\}/.test(source)) ?? '…';
}
