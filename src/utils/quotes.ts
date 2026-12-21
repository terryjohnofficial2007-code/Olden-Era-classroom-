export interface ScholarQuote {
  text: string;
  author: string;
  origin?: string;
}

export const SCHOLAR_QUOTES: ScholarQuote[] = [
  // Africa
  {
    text: 'Education is the most powerful weapon which you can use to change the world.',
    author: 'Nelson Mandela',
    origin: 'South Africa · Statesman',
  },
  {
    text: 'You cannot protect the environment unless you empower people, you inform them, and you help them understand that these resources are their own.',
    author: 'Wangari Maathai',
    origin: 'Kenya · Environmental Science',
  },
  {
    text: 'Do your little bit of good where you are; it’s those little bits of good put together that overwhelm the world.',
    author: 'Desmond Tutu',
    origin: 'South Africa · Peace & Ethics',
  },
  {
    text: 'The story is our escort; without it, we are blind.',
    author: 'Chinua Achebe',
    origin: 'Nigeria · Literature',
  },
  {
    text: 'Stories matter. Many stories matter. Stories have been used to dispossess and to malign, but stories can also be used to empower and to humanize.',
    author: 'Chimamanda Ngozi Adichie',
    origin: 'Nigeria · Literature',
  },
  {
    text: 'Education is not a way of escaping the country’s poverty. It is a way of fighting it.',
    author: 'Julius Nyerere',
    origin: 'Tanzania · Education & Statesmanship',
  },
  {
    text: 'Haba na haba hujaza kibaba: Little by little fills the measure.',
    author: 'Swahili Proverb',
    origin: 'East Africa · Proverb',
  },
  {
    text: 'Nea onnim no sua a, ohu: One who does not know can know from learning.',
    author: 'Akan Proverb',
    origin: 'Ghana · Adinkra Wisdom',
  },
  {
    text: 'When spider webs unite, they can tie up a lion.',
    author: 'Ethiopian Proverb',
    origin: 'Ethiopia · Oral Tradition',
  },
  {
    text: 'Umuntu ngumuntu ngabantu: I am because we are.',
    author: 'Ubuntu Tradition',
    origin: 'Southern Africa · Philosophy',
  },

  // South Asia, East Asia & Southeast Asia
  {
    text: 'The highest education is that which does not merely give us information but makes our life in harmony with all existence.',
    author: 'Rabindranath Tagore',
    origin: 'India · Literature & Pedagogy',
  },
  {
    text: 'Strength does not come from physical capacity. It comes from an indomitable will.',
    author: 'Mahatma Gandhi',
    origin: 'India · Philosophy & Leadership',
  },
  {
    text: 'An equation for me has no meaning, unless it expresses a thought of God.',
    author: 'Srinivasa Ramanujan',
    origin: 'India · Pure Mathematics',
  },
  {
    text: 'Dream, dream, dream. Dreams transform into thoughts and thoughts result in action.',
    author: 'A. P. J. Abdul Kalam',
    origin: 'India · Aerospace & Education',
  },
  {
    text: 'One child, one teacher, one book, one pen can change the world.',
    author: 'Malala Yousafzai',
    origin: 'Pakistan · Education Advocacy',
  },
  {
    text: 'When you know a thing, to hold that you know it; and when you do not know a thing, to allow that you do not know it: this is knowledge.',
    author: 'Confucius',
    origin: 'China · Analects II.17',
  },
  {
    text: 'Not having heard something is not as good as having heard it; having heard it is not as good as having seen it; having seen it is not as good as knowing it; knowing it is not as good as putting it into practice.',
    author: 'Xunzi',
    origin: 'China · Classical Philosophy',
  },
  {
    text: 'A journey of a thousand miles begins with a single step.',
    author: 'Laozi',
    origin: 'China · Tao Te Ching',
  },
  {
    text: 'Nana korobi ya oki: Fall seven times, stand up eight.',
    author: 'Japanese Proverb',
    origin: 'Japan · Resilience',
  },
  {
    text: 'Do not seek to follow in the footsteps of the wise; seek what they sought.',
    author: 'Matsuo Bashō',
    origin: 'Japan · Poetry',
  },
  {
    text: 'Pain is inevitable. Suffering is optional.',
    author: 'Haruki Murakami',
    origin: 'Japan · Literature',
  },
  {
    text: 'The youth is the hope of our future.',
    author: 'José Rizal',
    origin: 'Philippines · Literature & Reform',
  },

  // Middle East & Central Asia
  {
    text: 'The beauty of mathematics only shows itself to more patient followers.',
    author: 'Maryam Mirzakhani',
    origin: 'Iran · Mathematics',
  },
  {
    text: 'The teacher who walks in the shadow of the temple, among his followers, gives not of his wisdom but rather of his faith and his lovingness.',
    author: 'Kahlil Gibran',
    origin: 'Lebanon · Literature',
  },
  {
    text: 'Let the beauty of what you love be what you do.',
    author: 'Rumi',
    origin: 'Persia · Poetry',
  },
  {
    text: 'You can tell whether a man is clever by his answers. You can tell whether a man is wise by his questions.',
    author: 'Naguib Mahfouz',
    origin: 'Egypt · Literature',
  },

  // Latin America & the Caribbean
  {
    text: 'Whoever teaches learns in the act of teaching, and whoever learns teaches in the act of learning.',
    author: 'Paulo Freire',
    origin: 'Brazil · Pedagogy',
  },
  {
    text: 'One can perfectly well philosophize while cooking supper.',
    author: 'Sor Juana Inés de la Cruz',
    origin: 'Mexico · Poetry & Philosophy',
  },
  {
    text: 'I have always imagined that Paradise will be a kind of library.',
    author: 'Jorge Luis Borges',
    origin: 'Argentina · Literature',
  },
  {
    text: 'Life is not what one lived, but what one remembers and how one remembers it in order to recount it.',
    author: 'Gabriel García Márquez',
    origin: 'Colombia · Literature',
  },
  {
    text: 'There are many things that can wait; the child cannot.',
    author: 'Gabriela Mistral',
    origin: 'Chile · Poetry & Education',
  },

  // Europe & Ancient Mediterranean
  {
    text: 'The roots of education are bitter, but the fruit is sweet.',
    author: 'Aristotle',
    origin: 'Ancient Greece · Philosophy',
  },
  {
    text: 'The mind is not a vessel to be filled, but a fire to be kindled.',
    author: 'Plutarch',
    origin: 'Ancient Greece · Moralia',
  },
  {
    text: 'Wonder is the beginning of wisdom.',
    author: 'Socrates',
    origin: 'Ancient Greece · Theaetetus',
  },
  {
    text: 'While we teach, we learn.',
    author: 'Seneca',
    origin: 'Ancient Rome · Letters from a Stoic',
  },
  {
    text: 'Look within. Within is the fountain of good, and it will ever bubble up, if thou wilt ever dig.',
    author: 'Marcus Aurelius',
    origin: 'Rome · Meditations VII.59',
  },
  {
    text: 'Wisdom is the daughter of experience.',
    author: 'Leonardo da Vinci',
    origin: 'Italy · Notebooks',
  },
  {
    text: 'The greatest sign of success for a teacher is to be able to say, “The children are now working as if I did not exist.”',
    author: 'Maria Montessori',
    origin: 'Italy · Pedagogy',
  },
  {
    text: 'Nothing in life is to be feared, it is only to be understood. Now is the time to understand more, so that we may fear less.',
    author: 'Marie Curie',
    origin: 'Poland & France · Physics & Chemistry',
  },
  {
    text: 'That brain of mine is something more than merely mortal, as time will show.',
    author: 'Ada Lovelace',
    origin: 'United Kingdom · Computing',
  },
  {
    text: 'We can only see a short distance ahead, but we can see plenty there that needs to be done.',
    author: 'Alan Turing',
    origin: 'United Kingdom · Computer Science',
  },
  {
    text: 'If I have seen further it is by standing on the shoulders of Giants.',
    author: 'Isaac Newton',
    origin: 'England · Physics & Mathematics',
  },
  {
    text: 'Attention is the rarest and purest form of generosity.',
    author: 'Simone Weil',
    origin: 'France · Philosophy',
  },
  {
    text: 'The heart has its reasons of which reason knows nothing.',
    author: 'Blaise Pascal',
    origin: 'France · Mathematics & Philosophy',
  },
  {
    text: 'Knowing is not enough; we must apply. Willing is not enough; we must do.',
    author: 'Johann Wolfgang von Goethe',
    origin: 'Germany · Literature & Science',
  },
  {
    text: 'He who has a why to live can bear almost any how.',
    author: 'Friedrich Nietzsche',
    origin: 'Germany · Philosophy',
  },
  {
    text: 'Music is a higher revelation than all wisdom and philosophy.',
    author: 'Ludwig van Beethoven',
    origin: 'Germany & Austria · Music',
  },
  {
    text: 'When we are no longer able to change a situation, we are challenged to change ourselves.',
    author: 'Viktor Frankl',
    origin: 'Austria · Psychiatry',
  },
  {
    text: 'Imagination is more important than knowledge. Knowledge is limited. Imagination encircles the world.',
    author: 'Albert Einstein',
    origin: 'Germany & USA · Theoretical Physics',
  },

  // North America & Oceania
  {
    text: 'An investment in knowledge pays the best interest.',
    author: 'Benjamin Franklin',
    origin: 'United States · Colonial Polymath',
  },
  {
    text: 'If there is no struggle there is no progress.',
    author: 'Frederick Douglass',
    origin: 'United States · Oratory & Reform',
  },
  {
    text: 'Education is a process of living and not a preparation for future living.',
    author: 'John Dewey',
    origin: 'United States · My Pedagogic Creed',
  },
  {
    text: 'Education must not simply teach work; it must teach life.',
    author: 'W. E. B. Du Bois',
    origin: 'United States · History & Sociology',
  },
  {
    text: 'The classroom remains the most radical space of possibility in the academy.',
    author: 'bell hooks',
    origin: 'United States · Pedagogy',
  },
  {
    text: 'Do the best you can until you know better. Then when you know better, do better.',
    author: 'Maya Angelou',
    origin: 'United States · Literature',
  },
  {
    text: 'Somewhere, something incredible is waiting to be known.',
    author: 'Carl Sagan',
    origin: 'United States · Astronomy',
  },
  {
    text: 'Study hard what interests you the most in the most undisciplined, irreverent and original manner possible.',
    author: 'Richard Feynman',
    origin: 'United States · Physics',
  },
  {
    text: 'Like what you do, and then you will do your best.',
    author: 'Katherine Johnson',
    origin: 'United States · Orbital Mathematics',
  },
  {
    text: 'Never limit yourself because of others’ limited imagination; never limit others because of your own limited imagination.',
    author: 'Mae Jemison',
    origin: 'United States · Engineering & Spaceflight',
  },
  {
    text: 'Those who dwell among the beauties and mysteries of the earth are never alone or weary of life.',
    author: 'Rachel Carson',
    origin: 'United States · Ecology',
  },
  {
    text: 'The most dangerous phrase in the language is, “We’ve always done it this way.”',
    author: 'Grace Hopper',
    origin: 'United States · Computer Science',
  },
  {
    text: 'Start where you are. Use what you have. Do what you can.',
    author: 'Arthur Ashe',
    origin: 'United States · Athletics & Activism',
  },
  {
    text: 'We are what we repeatedly do. Excellence, then, is not an act, but a habit.',
    author: 'Will Durant',
    origin: 'United States · History of Philosophy',
  },
  {
    text: 'In the end, just three things matter: How well we have lived, How well we have loved, How well we have learned to let go.',
    author: 'Jack Kornfield',
    origin: 'United States · Mindfulness',
  },
  {
    text: 'As we learn to be kind to ourselves, kindness becomes our natural way of meeting others.',
    author: 'Pema Chödrön',
    origin: 'North America · Contemplative Teaching',
  },
  {
    text: 'He aha te mea nui o te ao? He tangata, he tangata, he tangata: What is the most important thing in the world? It is people, it is people, it is people.',
    author: 'Māori Whakataukī',
    origin: 'Aotearoa / New Zealand · Proverb',
  },
  {
    text: 'Whāia te iti kahurangi ki te tūohu koe me he maunga teitei: Seek the treasure you value most dearly: if you bow your head, let it be to a lofty mountain.',
    author: 'Māori Whakataukī',
    origin: 'Aotearoa / New Zealand · Proverb',
  },

  // Anime & Modern Storytelling (Japan)
  {
    text: 'The difference between the novice and the master is that the master has failed more times than the novice has tried.',
    author: 'Koro-sensei',
    origin: 'Japan · Anime',
  },
  {
    text: 'Human beings are strong because we have the ability to change ourselves.',
    author: 'Saitama',
    origin: 'Japan · Anime',
  },
  {
    text: 'Hard work is worthless for those that don’t believe in themselves.',
    author: 'Rock Lee',
    origin: 'Japan · Anime',
  },
  {
    text: 'Believe in the you that believes in yourself.',
    author: 'Kamina',
    origin: 'Japan · Anime',
  },
  {
    text: 'Because people don’t have wings, we look for ways to fly.',
    author: 'Keishin Ukai',
    origin: 'Japan · Anime',
  },
  {
    text: 'Being weak means that there is room to grow.',
    author: 'Ittetsu Takeda',
    origin: 'Japan · Anime',
  },
  {
    text: 'A lesson without pain is meaningless. For you cannot gain something without sacrificing something else in return.',
    author: 'Edward Elric',
    origin: 'Japan · Anime',
  },
  {
    text: 'Whether you win or lose, looking back and learning from your experience is a part of life.',
    author: 'All Might',
    origin: 'Japan · Anime',
  },
  {
    text: 'If you don’t like your destiny, don’t accept it. Instead, have the courage to change it the way you want it to be.',
    author: 'Naruto Uzumaki',
    origin: 'Japan · Anime',
  },
  {
    text: 'Life is not a game of luck. If you wanna win, work hard.',
    author: 'Sora',
    origin: 'Japan · Anime',
  },
  {
    text: 'If you begin to regret, you’ll dull your future decisions and let others make your choices for you.',
    author: 'Erwin Smith',
    origin: 'Japan · Anime',
  },
  {
    text: 'The night is darkest just before dawn. Keep your eyes open so you don’t miss the rays of a new day.',
    author: 'Gintoki Sakata',
    origin: 'Japan · Anime',
  },
  {
    text: 'It is not wise to judge others based on your own perceptions and by their appearances.',
    author: 'Itachi Uchiha',
    origin: 'Japan · Anime',
  },
  {
    text: 'Someone who cannot sacrifice anything cannot change anything.',
    author: 'Armin Arlert',
    origin: 'Japan · Anime',
  },
];

const LAST_QUOTE_STORAGE_KEY = 'olden_era_last_quote_idx';

export function pickFreshQuote(excludeText?: string): ScholarQuote {
  const count = SCHOLAR_QUOTES.length;
  let lastIndex = -1;

  if (excludeText) {
    lastIndex = SCHOLAR_QUOTES.findIndex((q) => q.text === excludeText);
  }

  if (lastIndex < 0) {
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
