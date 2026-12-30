/** CP-06: 24 couply selfie pose prompts for Show Up. */
export const COUPLE_SELFIE_POSES: readonly string[] = [
  'Blow a kiss at the camera',
  'Half a heart with one hand, they will do the other half',
  'Kissy lips, eyes closed',
  'The face you make when I text you',
  'Wear something that reminds you of me',
  'Hold up the last thing I gave you',
  'Look at the camera like you look at me',
  'Hug a pillow and pretend',
  'Show me your sleepy goodnight face',
  'Point to where you want a kiss',
  'Mouth "I love you"',
  'Wrap yourself up like a present',
  'Same mug, same time',
  'Rest your cheek on your hand and miss me',
  'Write our day number on your palm',
  'Your best "I\'m yours" smile',
  'Hoodie up, only eyes showing',
  'Show me your view, with you in it',
  'Hand on your heart',
  'The outfit you\'d wear on our next date',
  'Pretend you just heard my voice',
  'Messy hair, don\'t care, still cute',
  'Send me your left dimple (or where it would be)',
  'Copy my pose from yesterday',
]

/** CP-04: 40 Adventure Wheel starter ideas (title | category | long_distance_ok). */
export interface StarterWheelIdea {
  title: string
  category: string
  long_distance_ok: boolean
}

export const STARTER_WHEEL_IDEAS: readonly StarterWheelIdea[] = [
  { title: 'Slow dance in the kitchen to our song', category: 'romantic', long_distance_ok: false },
  { title: 'Write each other a letter and read it out loud', category: 'romantic', long_distance_ok: true },
  { title: 'Recreate our first photo', category: 'romantic', long_distance_ok: false },
  { title: 'Forehead-to-forehead for one whole song', category: 'romantic', long_distance_ok: false },
  { title: 'Tell our story from the start, taking turns', category: 'romantic', long_distance_ok: true },
  { title: 'Star watching with one blanket', category: 'romantic', long_distance_ok: false },
  { title: 'Look at the moon at the same minute', category: 'romantic', long_distance_ok: true },
  { title: 'Candle dinner with phones away', category: 'date_night', long_distance_ok: false },
  { title: 'Dress up and have dinner on a video call', category: 'date_night', long_distance_ok: true },
  { title: 'First date, all over again', category: 'date_night', long_distance_ok: false },
  { title: 'Dessert first, dinner later', category: 'date_night', long_distance_ok: true },
  { title: 'Pick each other\'s outfit for the evening', category: 'date_night', long_distance_ok: true },
  { title: 'Ask each other 10 questions by candlelight', category: 'date_night', long_distance_ok: true },
  { title: 'Build a pillow fort and stay in it', category: 'cozy', long_distance_ok: false },
  { title: 'Rainy day, no plans, all cuddles', category: 'cozy', long_distance_ok: false },
  { title: 'Fall asleep on call', category: 'cozy', long_distance_ok: true },
  { title: 'Swap playlists and listen at the same time', category: 'cozy', long_distance_ok: true },
  { title: 'Hot chocolate and old photos', category: 'cozy', long_distance_ok: true },
  { title: 'Give each other a hand massage', category: 'cozy', long_distance_ok: false },
  { title: 'Cook the same recipe together', category: 'food', long_distance_ok: true },
  { title: 'Make pizza shaped like a heart', category: 'food', long_distance_ok: false },
  { title: 'Order for each other without asking', category: 'food', long_distance_ok: true },
  { title: 'Blind taste test with a blindfold', category: 'food', long_distance_ok: false },
  { title: 'Breakfast for dinner', category: 'food', long_distance_ok: true },
  { title: 'Try a dish from a country we want to visit', category: 'food', long_distance_ok: true },
  { title: 'Sunrise walk with warm drinks', category: 'outdoors', long_distance_ok: false },
  { title: 'Picnic on the floor if it rains', category: 'outdoors', long_distance_ok: false },
  { title: 'Send each other 5 photos from a walk', category: 'outdoors', long_distance_ok: true },
  { title: 'Fly a kite badly', category: 'outdoors', long_distance_ok: false },
  { title: 'Get on a train and pick a stop together', category: 'travel', long_distance_ok: false },
  { title: 'Tourists in our own city', category: 'travel', long_distance_ok: false },
  { title: 'Plan our dream trip in one hour', category: 'travel', long_distance_ok: true },
  { title: 'Watch the first film we ever talked about', category: 'movies', long_distance_ok: true },
  { title: 'Each pick one film the other must love', category: 'movies', long_distance_ok: true },
  { title: 'Film marathon, matching snacks', category: 'movies', long_distance_ok: true },
  { title: 'Draw each other in 60 seconds', category: 'games', long_distance_ok: true },
  { title: 'Loser owes 10 kisses', category: 'games', long_distance_ok: true },
  { title: 'Paint our future house', category: 'creative', long_distance_ok: true },
  { title: 'Make a tiny photo book of this month', category: 'creative', long_distance_ok: true },
  { title: 'Write a song about the pup', category: 'creative', long_distance_ok: true },
]

/** CP-07: Quick chips for feelings "because...", promises, and letter starters. */
export const BECAUSE_CHIPS: readonly string[] = [
  'you were in my head all day',
  'I saw something that looked like you',
  'you looked tired today',
  'you make me laugh',
  'I can\'t sleep',
  'it\'s been too long since the last one',
  'you did so well',
  'just because you\'re mine',
]

export const CP07_PROMISE_CHIPS: readonly { title: string; description: string }[] = [
  { title: '20 kisses, no questions asked', description: 'Redeemable right now, in one go or spread out.' },
  { title: 'One lazy morning in bed', description: 'No alarms, just us and cozy blankets.' },
  { title: 'I\'ll do your least favorite chore', description: 'Hand it over with zero complaints.' },
  { title: 'A massage, as long as you like', description: 'Shoulders, back, hands — you pick.' },
  { title: 'You win the next argument', description: 'Play this card for instant peace and a kiss.' },
  { title: 'Breakfast in bed', description: 'Made with love and served warm.' },
  { title: 'A day where you choose everything', description: 'Food, movie, playlist, route — all yours.' },
  { title: 'One long hug when you come home', description: 'At least a full minute before letting go.' },
  { title: 'A handwritten letter', description: 'On real paper, folded carefully for you.' },
  { title: 'A photo together, dressed up', description: 'Just to frame and keep forever.' },
  { title: 'I\'ll sing to you', description: 'Even if it makes us both laugh.' },
  { title: 'One sorry, already accepted', description: 'For any tiny oops along the way.' },
]

export const LETTER_STARTERS: readonly string[] = [
  'I never told you, but…',
  'The first time I saw you…',
  'When I\'m old I want to remember…',
  'On hard days, please read this: ',
  'Things I love about you that you don\'t know: ',
  'If I could have one more minute of…',
  'To the you of next year: ',
  'Thank you for the time you…',
  'I\'m sorry about…',
  'Tonight I miss…',
]

/** R-04: 10 extra romantic feelings metadata. */
export const EXTRA_FEELINGS: readonly {
  type: string
  emoji: string
  label: string
  receivedTitle: string
}[] = [
  { type: 'forehead_kiss', emoji: '😘', label: 'Forehead kiss', receivedTitle: 'sent you a forehead kiss' },
  { type: 'cuddle', emoji: '🫂', label: 'Cuddle', receivedTitle: 'wrapped you in a cuddle' },
  { type: 'i_love_you', emoji: '❤️', label: 'I love you', receivedTitle: 'whispered "I love you"' },
  { type: 'good_morning', emoji: '☀️', label: 'Good morning, love', receivedTitle: 'said good morning, love' },
  { type: 'goodnight_kiss', emoji: '🌙', label: 'Goodnight kiss', receivedTitle: 'sent a goodnight kiss' },
  { type: 'so_cute', emoji: '🥹', label: "You're so cute", receivedTitle: "thinks you're so cute" },
  { type: 'come_here', emoji: '🫶', label: 'Come here', receivedTitle: 'wants you right here' },
  { type: 'im_sorry', emoji: '🤍', label: "I'm sorry", receivedTitle: 'sent a gentle sorry' },
  { type: 'holding_you', emoji: '💞', label: 'Holding you', receivedTitle: 'is holding you close' },
  { type: 'save_dance', emoji: '💃', label: 'Save me a dance', receivedTitle: 'wants to save a dance with you' },
]
