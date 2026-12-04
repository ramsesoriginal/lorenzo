/* RFC 0058 prototype: made-up works. Nothing here is saved or sent.
   A node is an Edition, a Chapter or a Scene: its own blocks, then its child Chapters.
   A block: t ('p', 'h', 'quote', 'alt'), src (LorenzoScript), and optionally aud (who can see it, when narrower
   than the work: a later feature, S3), style (a named style, S4), byline (S5), alts and chosen (S7). */
window.RW = {
  entries: {
    'Taren Holt': { kind: 'Being', icon: 'kind-being', app: 'Beings', lines: ['Ferryman’s son, thirty-four', 'Eyes: grey', 'Left Dunmore in the spring of 1346'], seen: 7 },
    'Dunmore': { kind: 'Place', icon: 'kind-location', app: 'Maps', lines: ['A ferry town on the salt flats', 'Under the Salt Guild since 1312'], seen: 4 },
    'Wren': { kind: 'Being', icon: 'kind-being', app: 'Beings', lines: ['Taren’s sister', 'Eyes: green'], seen: 3 },
    'the Salt Guild': { kind: 'Group', icon: 'kind-group', app: 'Beings', lines: ['Holds the ferry licences', 'Meets at the guild hall'], seen: 2 },
    'Orlea Vint': { kind: 'Being', icon: 'kind-being', app: 'Beings', lines: ['Writes “Whispers” for the Crier', 'Not to be trusted'], seen: 5 },
    'Vorlath': { kind: 'Being', icon: 'kind-being', app: 'Beings', lines: ['The usurper’s lieutenant', 'Spared in session 11'], seen: 6 },
    'the Drowned Gods': { kind: 'Group', icon: 'kind-group', app: 'Beings', lines: ['Old gods of the harbour', 'Worship forbidden since 1290'], seen: 9 }
  },
  works: [
    { id: 'salt', title: 'The Salt Road', kind: 'Book', root: 'salt-ed', look: 'plain', share: 'Only you', edited: 'Today, 09:12', words: 0 },
    { id: 'crier', title: 'The Harbour Crier', kind: 'Book', root: 'crier-14', look: 'front', share: 'Everyone at the table', edited: 'Yesterday', words: 0, edition: 'Issue 14' },
    { id: 'prep', title: 'Session 12: The lieutenant', kind: 'Chapter', root: 'prep', look: 'plain', share: 'Only you', edited: 'Wednesday', words: 0 },
    { id: 'treatise', title: 'A Treatise on the Drowned Gods', kind: 'Book', root: 'tr-ed', look: 'tome', share: 'Everyone at the table', edited: '2 Dec', words: 0 }
  ],
  nodes: {
    /* ---- Maren's novel */
    'salt-ed': { title: 'The Salt Road', kind: 'edition', children: ['c1', 'c2', 'c3', 'c4', 'c5'], blocks: [] },
    c1: { title: 'The ferry at Dunmore', kind: 'chapter', children: [], blocks: [
      { t: 'p', src: 'The ferry left [[Dunmore]] an hour before light, as it always had, and [[Taren Holt]] stood at the rail with his collar up against the salt wind.' },
      { t: 'p', src: 'Nobody spoke on the first crossing. The *Gull* was old, and her timbers complained in a voice the whole town knew.' },
      { t: 'p', src: 'He had not meant to come back. He had told **everyone** he would not come back.^[He had told Wren twice, which in the Holt family counted as an oath.]' }
    ] },
    c2: { title: 'Taren', kind: 'chapter', children: [], blocks: [
      { t: 'p', src: '[[Taren Holt]] had his father’s hands and, people said, his mother’s silences. His eyes were grey as the flats at low tide.' },
      { t: 'p', src: 'At the landing, [[Wren]] was waiting with a lantern she did not need. She looked at him the way you look at weather.' },
      { t: 'h', src: 'The ledger' },
      { t: 'p', src: 'The ledger was where it had always been, under the counter, behind the tins. The last entry was in his father’s hand, and it was not a fare.' },
      { t: 'p', src: 'It was a name: [[the Salt Guild]], and a sum large enough to buy the ferry twice.' }
    ] },
    c3: { title: 'Grey water', kind: 'chapter', children: ['c3a', 'c3b'], blocks: [
      { t: 'p', src: 'The storm came in sideways, the way the old ones did.' }
    ] },
    c3a: { title: 'The crossing', kind: 'chapter', children: [], blocks: [{ t: 'p', src: 'Halfway across, the rope parted.' }] },
    c3b: { title: 'The far bank', kind: 'chapter', children: [], blocks: [{ t: 'p', src: 'They came ashore a mile below the landing, in the reeds.' }] },
    c4: { title: 'The guild hall', kind: 'chapter', children: [], blocks: [{ t: 'p', src: 'The guild hall smelled of wax and old money.' }] },
    c5: { title: 'Salt', kind: 'chapter', children: [], blocks: [{ t: 'p', src: 'In the end, it was the salt that kept the secret.' }] },

    /* ---- Sanne's newspaper: an issue is an Edition; each piece is a Scene with a named style and a byline */
    'crier-14': { title: 'Issue 14', kind: 'edition', children: ['mast', 'lead', 'smug', 'notice', 'gossip'], blocks: [] },
    mast: { title: 'Masthead', kind: 'scene', shared: true, style: 'Masthead', children: [], blocks: [
      { t: 'p', src: '**THE HARBOUR CRIER**' },
      { t: 'p', src: 'Fourthday, 14 Reaping, 1347 · One copper' }
    ] },
    lead: { title: 'Fire at the guild hall', kind: 'scene', style: 'Lead', byline: 'The Editor', children: [], blocks: [
      { t: 'p', src: 'Flames were seen above [[the Salt Guild]] hall shortly after the second bell. The night watch formed a chain from the harbour steps.' },
      { t: 'p', src: 'No one was hurt. The guild’s ledgers, a clerk told the Crier, were “mostly” saved.' }
    ] },
    smug: { title: 'Smugglers at Gull’s Rest', kind: 'scene', style: 'Short', byline: 'A friend of the paper', aud: 'Gull’s Rest crowd', children: [], blocks: [
      { t: 'p', src: 'Those who drink at Gull’s Rest will know the cellar door is not for barrels alone.' }
    ] },
    notice: { title: 'Notices', kind: 'scene', style: 'Notice box', children: [], blocks: [
      { t: 'p', src: 'LOST: one grey cat, answers to nothing. Reward from the chandler.' },
      { t: 'p', src: 'The ferry will not run on Sixthday.' }
    ] },
    gossip: { title: 'Whispers', kind: 'scene', style: 'Gossip', byline: 'Orlea Vint', children: [], blocks: [
      { t: 'p', src: 'Which councillor was seen leaving the bathhouse by the *back* door? [[Orlea Vint]] knows, and so, darlings, will you.' }
    ] },

    /* ---- Rafael's session prep, with alternatives (S7) and two copies of one Scene to compare */
    prep: { title: 'Session 12: The lieutenant', kind: 'chapter', children: ['gate'], blocks: [
      { t: 'p', src: 'The players reach the bridge at dusk. [[Vorlath]] is waiting, unarmed, under a flag of truce.' },
      { t: 'alt', label: 'Vorlath’s monologue', chosen: 1, alts: [
        { name: 'Gloating', src: '“You spared me. You will learn what mercy costs in a city like this.”' },
        { name: 'Pleading', src: '“I have a daughter in the lower town. Let me take her out before the gate falls, and I will tell you where the powder is.”' },
        { name: 'Silent', src: 'He says nothing. He takes off his signet ring, sets it on the parapet, and walks away.' }
      ] },
      { t: 'p', src: 'If they follow him, go to the powder store. If not, the bells.' }
    ] },
    gate: { title: 'The East Gate', kind: 'scene', copyOf: 'Brother Aldric’s diary', children: [], blocks: [
      { t: 'p', src: 'On the fourteenth of Thawmonth the east gate fell, by treachery from within, and the Margrave’s men held the square until dawn.' }
    ] },

    /* ---- Tobi's in-game book: a look (S4) and a GM-only passage inside the same Chapter (S3) */
    'tr-ed': { title: 'A Treatise on the Drowned Gods', kind: 'edition', children: ['t1', 't2'], blocks: [] },
    t1: { title: 'Of their names', kind: 'chapter', children: [], blocks: [
      { t: 'p', src: 'Of [[the Drowned Gods]] the harbour folk will name but three, and those only at low tide.' },
      { t: 'p', src: 'The eldest is called the Weigher, for it is said she weighs the drowned against their sins.^[So says the fishwife at the north steps, who is not to be argued with.]' },
      { t: 'p', aud: 'GM only', src: 'I believe the Weigher is not asleep but buried, under the harbour mole, and that the Guild knows it.' },
      { t: 'p', src: 'The second and third are named in the next chapter.' }
    ] },
    t2: { title: 'Of their worship', kind: 'chapter', children: [], blocks: [{ t: 'p', src: 'Worship was forbidden in 1290, which is to say it went indoors.' }] }
  },
  history: {
    c2: [
      { at: 'Today, 09:12', who: 'You', name: '', src: null },
      { at: 'Yesterday, 22:40', who: 'You', name: 'Before the ledger scene', src: '[[Taren Holt]] had his father’s hands and his mother’s silences. His eyes were green as the flats at low tide.\n\nAt the landing, [[Wren]] was waiting with a lantern.' },
      { at: '1 Dec, 18:05', who: 'You', name: '', src: 'Taren had his father’s hands.' }
    ]
  },
  copies: { gate: 'On the fifteenth of Thawmonth, the night after the feast, the east gate was opened to us, and I thanked God for it, and for the silver.' },
  backlinks: { c2: ['Chapter 4, “The guild hall”', 'Notes: Taren’s timeline', 'Beings: Taren Holt'] }
};
