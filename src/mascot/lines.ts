// What Bean says when tapped (PROJECT.md §6b): one pool per mood, 10+ lines each, every line
// under 60 characters. Tone rules, checked by tests/mascot.test.ts:
// - Praise effort and consistency (showing up, logging), never eating less.
// - No numbers (so never a calorie count), no "only", nothing about bodies or looks.
// - No scolding, guilt or sadness. Over-goal and weight-up days get cozy, supportive lines.
// - `idle` doubles as the neutral mood for very low days, so its lines never praise anything.
import type { Mood } from './moods';

export const LINE_MAX = 59;

export const LINES: Readonly<Record<Mood, readonly string[]>> = {
  idle: [
    'Hi there!',
    'Ready when you are.',
    'Just hanging out.',
    'Nice to see you.',
    'Here if you need me.',
    'How’s your day going?',
    'Hello, friend!',
    'Just a little bean, being a bean.',
    'My sprout says hi.',
    'One meal at a time.',
    'I’ll be right here.',
    'Tap Add whenever you like.',
  ],
  happy: [
    'Got it! Thanks for logging.',
    'Logged! You’re on it.',
    'Another one in the book!',
    'Tracking like a pro.',
    'Yay, noted!',
    'Thanks for keeping me posted!',
    'Every entry helps.',
    'Saved and sorted!',
    'You showed up again!',
    'Little habits, big wins.',
    'Done and dusted!',
    'Love the follow-through.',
  ],
  cheer: [
    'Woohoo! You’re on a roll!',
    'Hooray for showing up!',
    'Confetti time!',
    'That’s worth a little dance!',
    'Big cheer for you!',
    'High five! Well, high nub.',
    'Step by step, you’re doing it!',
    'Yay! Keep that rhythm going!',
    'Party in the sprout!',
    'You kept going. That’s huge!',
    'Consistency for the win!',
    'Milestone unlocked!',
  ],
  cozy: [
    'One day doesn’t define the week.',
    'Cozy day. Tomorrow’s fresh!',
    'Every day counts, even this one.',
    'Logging it all is the real win.',
    'Blanket on, worries off.',
    'You kept track. That matters.',
    'Ups and downs are part of it.',
    'Steady habits beat perfect days.',
    'Being honest with the log is brave.',
    'Warm mug, kind thoughts.',
    'Numbers wiggle. Habits stick.',
    'Let’s take it easy. You’re doing fine.',
  ],
  sleepy: [
    'Yawn… getting late.',
    'Zzz… oh! Hi there.',
    'Sleepy sprout hours.',
    'It’s cozy o’clock.',
    'Late night? I’ll keep watch.',
    'Mmm, five more minutes…',
    'Tomorrow starts fresh.',
    'Nighty night soon?',
    'Still here, just drowsy.',
    'The stars are out. Hi!',
    'Pillow thoughts…',
  ],
  proud: [
    'A full week, every day logged!',
    'A medal for your consistency!',
    'So proud of your streak!',
    'You showed up all week!',
    'This medal is for you.',
    'Week after week. Wow.',
    'Steady and consistent. Love it.',
    'Gold star habits!',
    'Shiny medal, shiny habit.',
    'Consistency champ!',
    'Every single day. Amazing!',
    'Your habits are blooming!',
  ],
};

/**
 * A random line from `mood`'s pool, never the same as `previous` (so tapping twice always says
 * something new). `random` is injectable for tests.
 */
export function pickLine(
  mood: Mood,
  previous?: string | null,
  random: () => number = Math.random,
): string {
  const pool = LINES[mood];
  const choices = pool.length > 1 ? pool.filter((line) => line !== previous) : pool;
  const index = Math.min(choices.length - 1, Math.floor(random() * choices.length));
  return choices[index];
}
