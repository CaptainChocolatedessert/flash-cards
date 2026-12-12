/**
 * Words that a spoken prompt cannot tell apart.
 *
 * Each group is a set of spellings a child could reasonably write on hearing
 * the same sound. A word in the list that belongs to any group is never asked by
 * audio alone: it comes with a sentence that has the word blanked out, so the
 * meaning says which spelling is wanted. See DESIGN.md, "Cloze sentences".
 *
 * **Why this list exists separately from the "Homophones" set.** The word list
 * already has a "Homophones" set and a "Commonly confused" set, and those were
 * the only words held back at first. But sound-alikes are everywhere in it —
 * `for`/`four`, `ate`/`eight`, `by`/`buy`, `no`/`know` are Dolch sight words in
 * different sets, and `colonel`, `discrete` and `assistance` sit in lists about
 * something else entirely. Which set a word came from says nothing about what
 * it sounds like, so the hold has to be driven off pronunciation.
 *
 * **Partners need not be in the word list.** `won` is not a word the game asks,
 * but a child who hears "one" may well write it. Partners are listed so that
 * (a) the sentence can be checked not to give the answer away by containing a
 * partner, and (b) a child who writes the partner can be told they wrote a real
 * word, just not this one.
 *
 * **Groups are not transitive, which is why a word may sit in two.** `read` can
 * be said "reed" or "red", so it is grouped with each, but `red` and `reed`
 * sound nothing alike.
 *
 * Near-misses are included where the difference is lost in ordinary speech:
 * `accept`/`except`, `affect`/`effect`, `precedent`/`president`. A child mixing
 * those up is making exactly the mistake the sentence is there to catch.
 */
export const SOUND_ALIKE_GROUPS: readonly (readonly string[])[] = [
  // --- the "Homophones" set, grade 4 ---------------------------------------
  ["their", "there", "they're"],
  ["your", "you're", "yore"],
  ["its", "it's"],
  ["to", "too", "two"],
  ["hear", "here"],
  ["whose", "who's"],
  ["threw", "through"],
  ["weather", "whether"],
  ["peace", "piece"],
  ["plain", "plane"],
  ["right", "write", "rite"],
  ["sea", "see"],
  ["some", "sum"],
  ["tail", "tale"],
  ["wait", "weight"],
  ["waist", "waste"],
  ["break", "brake"],
  ["flour", "flower"],
  ["knight", "night"],
  ["hole", "whole"],
  ["meat", "meet"],
  ["road", "rode", "rowed"],
  ["steal", "steel"],

  // --- the "Commonly confused" set, grade 7 ---------------------------------
  // The set also holds pairs that sound nothing alike — among/between, lay/lie,
  // imply/infer. Those are confused in *meaning*, not sound, so they are not
  // grouped here; they still get sentences, because the whole set does.
  ["accept", "except"],
  ["affect", "effect"],
  ["allusion", "illusion"],
  ["assure", "ensure", "insure"],
  ["capital", "capitol"],
  ["cite", "site", "sight"],
  ["complement", "compliment"],
  ["council", "counsel"],
  ["desert", "dessert"],
  ["elicit", "illicit"],
  ["eminent", "imminent"],
  ["farther", "further"],
  ["formally", "formerly"],
  ["loose", "lose"],
  ["moral", "morale"],
  ["passed", "past"],
  ["personal", "personnel"],
  ["precede", "proceed"],
  ["principal", "principle"],
  ["stationary", "stationery"],
  ["than", "then"],

  // --- sight words, kindergarten to grade 3 ---------------------------------
  // Both spellings of these first six pairs are in the word list, so the game
  // could ask one and reject the other.
  ["for", "four", "fore"],
  ["ate", "eight"],
  ["by", "buy", "bye"],
  ["no", "know"],
  ["would", "wood"],
  ["i", "eye", "aye"],
  ["red", "read"],
  ["read", "reed"],
  ["one", "won"],
  ["blue", "blew"],
  ["new", "knew", "gnu"],
  ["our", "hour"],
  ["be", "bee"],
  ["where", "wear", "ware"],
  ["sun", "son"],
  ["so", "sew", "sow"],
  ["made", "maid"],
  ["which", "witch"],
  ["way", "weigh", "whey"],
  ["not", "knot"],
  ["do", "due", "dew"],
  ["him", "hymn"],
  ["or", "oar", "ore"],
  ["bear", "bare"],
  ["rain", "reign", "rein"],
  ["horse", "hoarse"],
  ["morning", "mourning"],
  ["feet", "feat"],
  ["time", "thyme"],
  ["shoe", "shoo"],
  ["ring", "wring"],
  ["bread", "bred"],
  ["ball", "bawl"],
  ["find", "fined"],
  ["in", "inn"],
  ["seed", "cede"],
  // Unlikely clashes: the other word would rarely occur to a child. A sentence
  // costs nothing, though, and it means the game never has to be argued with.
  ["we", "wee"],
  ["you", "ewe", "yew"],
  ["all", "awl"],
  ["bell", "belle"],
  ["been", "bin"],
  ["but", "butt"],

  // --- grades 4 to 8, outside the homophone sets ----------------------------
  ["very", "vary"],
  ["already", "all ready"],
  ["built", "billed"],
  ["straight", "strait"],
  ["clothes", "close"],
  ["assistance", "assistants"],
  ["attendance", "attendants"],
  ["dissent", "descent"],
  ["alter", "altar"],
  ["discrete", "discreet"],
  ["colonel", "kernel"],
  ["correspondence", "correspondents"],
  ["satire", "satyr"],
  ["precedent", "president"],
  ["censure", "censor"],
];

/**
 * A word spelled more than one accepted way, and the other spellings.
 *
 * Only spellings an American dictionary lists as standard: Merriam-Webster
 * gives `judgment or less commonly judgement`, `dialogue also dialog`, and so
 * on. British spellings (`favourite`, `jewellery`) are deliberately left out —
 * the children are in a New Jersey school, which would mark them wrong.
 */
export const ALTERNATE_SPELLINGS: Readonly<Record<string, readonly string[]>> = {
  judgment: ["judgement"],
  acknowledgment: ["acknowledgement"],
  dialogue: ["dialog"],
  monologue: ["monolog"],
  demagogue: ["demagog"],
  // The Dolch list spells it with a hyphen; most people now write it closed up.
  "good-bye": ["goodbye"],
};
