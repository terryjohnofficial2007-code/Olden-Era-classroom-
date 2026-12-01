export interface ScholarQuote {
  text: string;
  author: string;
}

export const SCHOLAR_QUOTES: ScholarQuote[] = [
  {
    text: 'In the end these things matter most: How well did you love? How fully did you live? How deeply did you let go?',
    author: 'Jack Kornfield',
  },
  {
    text: 'Education is the most powerful weapon which you can use to change the world.',
    author: 'Nelson Mandela',
  },
  {
    text: 'Nothing in life is to be feared, it is only to be understood. Now is the time to understand more, so that we may fear less.',
    author: 'Marie Curie',
  },
  {
    text: 'The roots of education are bitter, but the fruit is sweet.',
    author: 'Aristotle',
  },
  {
    text: 'Somewhere, something incredible is waiting to be known.',
    author: 'Carl Sagan',
  },
  {
    text: 'Tell me, I forget. Teach me, I remember. Involve me, I learn.',
    author: 'Benjamin Franklin',
  },
  {
    text: 'We are what we repeatedly do. Excellence, then, is not an act, but a habit.',
    author: 'Will Durant',
  },
  {
    text: 'Live as if you were to die tomorrow. Learn as if you were to live forever.',
    author: 'Mahatma Gandhi',
  },
  {
    text: 'Do the best you can until you know better. Then when you know better, do better.',
    author: 'Maya Angelou',
  },
  {
    text: 'The mind is not a vessel to be filled, but a fire to be kindled.',
    author: 'Plutarch',
  },
  {
    text: 'Learning never exhausts the mind.',
    author: 'Leonardo da Vinci',
  },
  {
    text: 'We cannot solve our problems with the same thinking we used when we created them.',
    author: 'Albert Einstein',
  },
  {
    text: 'As we learn to be kind to ourselves, kindness becomes our natural way of meeting others.',
    author: 'Pema Chödrön',
  },
  {
    text: 'Real knowledge is to know the extent of one’s ignorance.',
    author: 'Confucius',
  },
  {
    text: 'You have power over your mind—not outside events. Realize this, and you will find strength.',
    author: 'Marcus Aurelius',
  },
  {
    text: 'Let the beauty of what you love be what you do.',
    author: 'Rumi',
  },
  {
    text: 'Education is not preparation for life; education is life itself.',
    author: 'John Dewey',
  },
  {
    text: 'No thief, however skillful, can rob one of knowledge, and that is why knowledge is the best and safest treasure to acquire.',
    author: 'L. Frank Baum',
  },
  {
    text: 'Curiosity is the wick in the candle of learning.',
    author: 'William Arthur Ward',
  },
  {
    text: 'Luck is what happens when preparation meets opportunity.',
    author: 'Seneca',
  },
  {
    text: 'The classroom remains the most radical space of possibility in the academy.',
    author: 'bell hooks',
  },
  {
    text: 'That brain of mine is something more than merely mortal, as time will show.',
    author: 'Ada Lovelace',
  },
  {
    text: 'He who has a why to live for can bear almost any how.',
    author: 'Friedrich Nietzsche',
  },
  {
    text: 'Start where you are. Use what you have. Do what you can.',
    author: 'Arthur Ashe',
  },
  {
    text: 'Wisdom begins in wonder.',
    author: 'Socrates',
  },
  {
    text: 'Every question asked in sincerity opens a door no lecture alone could unlock.',
    author: 'Rabindranath Tagore',
  },
];

const LAST_QUOTE_STORAGE_KEY = 'olden_era_last_quote_idx';

export function pickFreshQuote(): ScholarQuote {
  const count = SCHOLAR_QUOTES.length;
  let lastIndex = -1;

  try {
    const stored = window.localStorage.getItem(LAST_QUOTE_STORAGE_KEY);
    if (stored !== null) {
      const parsed = Number.parseInt(stored, 10);
      if (Number.isInteger(parsed) && parsed >= 0 && parsed < count) {
        lastIndex = parsed;
      }
    }
  } catch {
    // Storage unavailable
  }

  let nextIndex = Math.floor(Math.random() * count);
  if (count > 1 && nextIndex === lastIndex) {
    nextIndex = (lastIndex + 1 + Math.floor(Math.random() * (count - 1))) % count;
  }

  try {
    window.localStorage.setItem(LAST_QUOTE_STORAGE_KEY, String(nextIndex));
  } catch {
    // Ignore storage quota errors
  }

  return SCHOLAR_QUOTES[nextIndex];
}
