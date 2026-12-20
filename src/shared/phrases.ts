/**
 * @file The messages and emoji people can send at a table.
 *
 * Only a message's position in its list is sent, so nobody can send words of their own. Add new ones to
 * the end: moving one would make pages still open on an older version show the wrong text.
 */

/** What people can say. The first 27 are the ones on cardgames.io, in its order. Messages are sent by position. */
export const PHRASES: readonly string[] = [
  'Happy Holidays!', 'Well played!', 'No table talk!', 'Oops!', 'Oh no!',
  'May the force be with you!', 'Good game!', 'Prepare to lose!', 'Hi',
  'BOOM!', 'Ouch!', "I'll be right back!", 'Thanks!', 'You are very good!',
  'Wow!', 'Stay safe!', "I've made a huge mistake!", 'My mistake!', 'Sorry',
  'Your turn!', 'I have to go.', '🍀 I was lucky', 'Bill taught you well!',
  'Technical difficulties', 'Play Ja Ja Ding Dong!',
  "There's Some Good in This World, Mr. Frodo", 'Best of Three?',
  'Hello!', 'Good luck!', 'Nice!', 'Sorry, partner!', 'Take your time',
]

/** The same ones as cardgames.io, including the four it adds for the holidays. */
export const EMOJI: readonly string[] = [
  '😀', '😂', '🙁', '😭', '🤔', '😠', '😮', '😜', '😎', '😵', '🤩', '😍', '🤯',
  '👑', '🍀', '👋', '👏', '👍', '👎', '🤘', '👌', '🖖', '❤️', '🎅', '🎄', '☃️',
]
