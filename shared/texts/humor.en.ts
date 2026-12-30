// Funny texts – ENGLISH. Data only (bands and picking live in shared/humor.ts).
// Original English jokes, not translations of the Czech ones. Max 70 characters, never about the player or a nation.
// English has wrong-guess reactions only: hints and the after-round card stay factual in English.

/** Wrong-guess reactions by distance band (keys = DIST_BANDS in shared/humor.ts). They say nothing about the target. */
export const REACTIONS_EN: Record<'neighbor' | 'b500' | 'b1500' | 'b4000' | 'b8000' | 'far', string[]> = {
  neighbor: [
    'Right street, wrong house.',
    'Close enough to borrow sugar.',
    'You could wave at it from here.',
    'Next door. Knock again.',
    'One fence away.',
    'So close you can hear their dog.',
    'Neighbourly, but no.',
    'Cross the line and you are there.',
  ],
  b500: [
    "One wrong turn. That's all.",
    'A short drive and a long sigh.',
    'So close the map is blushing.',
    'A day trip away.',
    'Almost. Annoyingly almost.',
    'Warm. Very warm.',
    'Just round the corner, sort of.',
    'Close, but no postcard.',
  ],
  b1500: [
    "That's a road trip, not a stroll.",
    'Warm, but not toasty.',
    'Pack snacks for this one.',
    'A long weekend away.',
    'Bring a playlist. A long one.',
    'Getting there. Slowly.',
    'Not far. Not close either.',
    'Good instinct, too much distance.',
  ],
  b4000: [
    "You're going to need a plane.",
    'Window seat recommended.',
    "That's a flight with a meal.",
    'Bold. Also wrong.',
    'Your suitcase just sighed.',
    'A long haul from here.',
    'Brave guess. Long way off.',
    'Somebody pack the travel pillow.',
  ],
  b8000: [
    'Jet lag included.',
    'Bring a passport and a good book.',
    'Half a world of enthusiasm.',
    'Even pilots would call this far.',
    "That's a commitment.",
    'Long way. Lovely confidence.',
    'Pack for every season.',
    'Bold direction. Long way off.',
  ],
  far: [
    'Correct planet, at least.',
    'Somewhere, a globe is laughing.',
    'Wrong side of the world. Full commitment.',
    "Any further and you'd lap the Earth.",
    'Points for confidence.',
    "That's a whole other horizon.",
    'Carrier pigeons would give up.',
    'Magnificently, heroically off.',
  ],
};

/** Reactions to the guessed place (only when the target is 1,500 km or more away). They reveal nothing about the target. */
export const GUESSED_EN: Record<string, string> = {
  IS: 'Iceland? Brave, but chilly.',
  AU: "G'day, but no.",
  BR: "Samba's great. The answer's elsewhere.",
  US: 'Supersized guess, wrong spot.',
  GL: 'Plenty of ice, zero answers.',
  JP: 'Beautifully wrong.',
  CA: 'Maple-flavoured miss.',
};
