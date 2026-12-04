/* RFC 0058 prototype: made-up works. Nothing here is saved or sent.
   A node is an Edition, a Chapter or a Scene: its own blocks, then its child Chapters.
   A block: t ('p', 'h', 'quote', 'pic', 'alt'), src (LorenzoScript), lv (a heading's level), and optionally aud (who can
   see it, when narrower than the work: S3, a list of reader ids), style (a named style, S4), alts and chosen (S7).
   A newspaper piece (a Scene) has a slot (Lead, Column, Box, Full width), a style and a byline (S4, S5).
   An Edition has its own in-world date and number (decision 3 of the persona check). */
window.RW = {
  entries: {
    "Taren Holt": {
      kind: "Being",
      icon: "kind-being",
      app: "Beings",
      lines: [
        "Ferryman’s son, thirty-four",
        "Eyes: grey",
        "Left Dunmore in the spring of 1346",
      ],
      seen: 7,
    },
    Dunmore: {
      kind: "Place",
      icon: "kind-location",
      app: "Maps",
      lines: [
        "A ferry town on the salt flats",
        "Under the Salt Guild since 1312",
      ],
      seen: 4,
    },
    Wren: {
      kind: "Being",
      icon: "kind-being",
      app: "Beings",
      lines: ["Taren’s sister", "Eyes: green"],
      seen: 3,
    },
    "the Salt Guild": {
      kind: "Group",
      icon: "kind-group",
      app: "Beings",
      lines: ["Holds the ferry licences", "Meets at the guild hall"],
      seen: 2,
    },
    "Orlea Vint": {
      kind: "Being",
      icon: "kind-being",
      app: "Beings",
      lines: ["Writes “Whispers” for the Crier", "Not to be trusted"],
      seen: 5,
    },
    "The Editor": {
      kind: "Being",
      icon: "kind-being",
      app: "Beings",
      lines: ["Runs the Crier from the chandler’s loft"],
      seen: 3,
    },
    Vorlath: {
      kind: "Being",
      icon: "kind-being",
      app: "Beings",
      lines: ["The usurper’s lieutenant", "Spared in session 11"],
      seen: 6,
    },
    "the Drowned Gods": {
      kind: "Group",
      icon: "kind-group",
      app: "Beings",
      lines: ["Old gods of the harbour", "Worship forbidden since 1290"],
      seen: 9,
    },
  },
  /* who can read: people, groups of people, and in-world groups whose members are known (S3, S10) */
  readers: {
    you: { name: "You, the author", short: "you", icon: "account" },
    mira: {
      name: "Mira",
      short: "Mira",
      icon: "account",
      note: "plays Ysolde",
    },
    joss: {
      name: "Joss",
      short: "Joss",
      icon: "account",
      note: "plays Brannoc",
    },
    table: {
      name: "Everyone at the table",
      short: "everyone at the table",
      icon: "kind-group",
      members: ["mira", "joss"],
    },
    gulls: {
      name: "Gull’s Rest crowd",
      short: "the Gull’s Rest crowd",
      icon: "kind-group",
      members: ["joss"],
      note: "characters who drink there: Brannoc",
    },
    gm: { name: "GM only", short: "the GM", icon: "private", members: [] },
  },
  works: [
    {
      id: "salt",
      title: "The Salt Road",
      kind: "Book",
      root: "salt-ed",
      look: "plain",
      share: [],
      mine: true,
      edited: "Today, 09:12",
    },
    {
      id: "prep",
      title: "Session 12: The lieutenant",
      kind: "Chapter",
      root: "prep",
      look: "plain",
      share: [],
      mine: true,
      edited: "Wednesday",
    },
    {
      id: "crier",
      title: "The Harbour Crier",
      kind: "Book",
      root: "crier-14",
      look: "front",
      share: ["table"],
      mine: false,
      owner: "Sanne",
      edited: "Yesterday",
      editions: ["crier-14"],
      child: "piece",
    },
    {
      id: "treatise",
      title: "A Treatise on the Drowned Gods",
      kind: "Book",
      root: "tr-ed",
      look: "tome",
      share: ["table"],
      mine: false,
      owner: "Tobi",
      edited: "2 Dec",
      author: "Ysolde of the North Steps",
    },
  ],
  nodes: {
    /* ---- Maren's novel */
    "salt-ed": {
      title: "The Salt Road",
      kind: "edition",
      children: ["c1", "c2", "c3", "c4", "c5"],
      blocks: [],
    },
    c1: {
      title: "The ferry at Dunmore",
      kind: "chapter",
      children: [],
      blocks: [
        {
          t: "p",
          src: "The ferry left [[Dunmore]] an hour before light, as it always had, and [[Taren Holt]] stood at the rail with his collar up against the salt wind.",
        },
        {
          t: "p",
          src: "Nobody spoke on the first crossing. The *Gull* was old, and her timbers complained in a voice the whole town knew.",
        },
        {
          t: "p",
          src: "He had not meant to come back. He had told **everyone** he would not come back.^[He had told [[Wren]] twice, which in the Holt family counted as an oath.]",
        },
      ],
    },
    c2: {
      title: "Taren",
      kind: "chapter",
      children: [],
      blocks: [
        {
          t: "p",
          src: "[[Taren Holt]] had his father’s hands and, people said, his mother’s silences. His eyes were grey as the flats at low tide.",
        },
        {
          t: "p",
          src: "At the landing, [[Wren]] was waiting with a lantern she did not need. She looked at him the way you look at weather.",
        },
        { t: "h", lv: 2, src: "The ledger" },
        {
          t: "p",
          src: "The ledger was where it had always been, under the counter, behind the tins. The last entry was in his father’s hand, and it was not a fare.^[The Holts kept fares in chalk on the cabin door; ink was for debts.]",
        },
        {
          t: "p",
          src: "It was a name: [[the Salt Guild]], and a sum large enough to buy the ferry twice.",
        },
      ],
    },
    c3: {
      title: "Grey water",
      kind: "chapter",
      children: ["c3a", "c3b"],
      blocks: [
        {
          t: "p",
          src: "The storm came in sideways, the way the old ones did.",
        },
      ],
    },
    c3a: {
      title: "The crossing",
      kind: "chapter",
      children: [],
      blocks: [{ t: "p", src: "Halfway across, the rope parted." }],
    },
    c3b: {
      title: "The far bank",
      kind: "chapter",
      children: [],
      blocks: [
        {
          t: "p",
          src: "They came ashore a mile below the landing, in the reeds.",
        },
      ],
    },
    c4: {
      title: "The guild hall",
      kind: "chapter",
      children: [],
      blocks: [{ t: "p", src: "The guild hall smelled of wax and old money." }],
    },
    c5: {
      title: "Salt",
      kind: "chapter",
      children: [],
      blocks: [
        { t: "p", src: "In the end, it was the salt that kept the secret." },
      ],
    },

    /* ---- Sanne's newspaper: an issue is an Edition with its own date and number; each piece is a Scene with a slot,
       a style and a byline. The masthead is one Scene shared by every issue. */
    "crier-14": {
      title: "Issue 14",
      kind: "edition",
      number: 14,
      date: "Fourthday, 14 Reaping, 1347",
      children: ["mast", "lead", "smug", "notice", "gossip"],
      blocks: [],
    },
    mast: {
      title: "Masthead",
      kind: "scene",
      shared: true,
      slot: "Full width",
      style: "Masthead",
      children: [],
      blocks: [
        { t: "p", src: "**THE HARBOUR CRIER**" },
        { t: "p", src: "Printed at the chandler’s loft, Dunmore · One copper" },
      ],
    },
    lead: {
      title: "Fire at the guild hall",
      kind: "scene",
      slot: "Lead",
      style: "Plain",
      byline: "The Editor",
      children: [],
      blocks: [
        {
          t: "p",
          src: "Flames were seen above [[the Salt Guild]] hall shortly after the second bell. The night watch formed a chain from the harbour steps, and by the third bell the roof was out.",
        },
        {
          t: "pic",
          src: "The guild hall from the harbour steps, the morning after.",
        },
        {
          t: "p",
          src: "No one was hurt. The guild’s ledgers, a clerk told the Crier, were “mostly” saved. The guild has offered a reward for news of the cause.",
        },
        { t: "quote", src: "“Mostly saved is a phrase I shall remember.”" },
        {
          t: "p",
          src: "The hall will reopen after the Reaping fair, the guild says, in the old counting house by the ropewalk.",
        },
      ],
    },
    smug: {
      title: "Smugglers at Gull’s Rest",
      kind: "scene",
      slot: "Column",
      style: "Plain",
      byline: "A friend of the paper",
      aud: ["gulls"],
      children: [],
      blocks: [
        {
          t: "p",
          src: "Those who drink at Gull’s Rest will know the cellar door is not for barrels alone.",
        },
      ],
    },
    notice: {
      title: "Notices",
      kind: "scene",
      slot: "Box",
      style: "Notice",
      children: [],
      blocks: [
        {
          t: "p",
          src: "LOST: one grey cat, answers to nothing. Reward from the chandler.",
        },
        { t: "p", src: "The ferry will not run on Sixthday." },
      ],
    },
    gossip: {
      title: "Whispers",
      kind: "scene",
      slot: "Column",
      style: "Gossip",
      byline: "Orlea Vint",
      children: [],
      blocks: [
        {
          t: "p",
          src: "Which councillor was seen leaving the bathhouse by the *back* door? [[Orlea Vint]] knows, and so, darlings, will you.",
        },
      ],
    },

    /* ---- Rafael's session prep, with alternatives (S7) and copies of one Scene to compare */
    prep: {
      title: "Session 12: The lieutenant",
      kind: "chapter",
      children: ["gate"],
      blocks: [
        {
          t: "p",
          src: "The players reach the bridge at dusk. [[Vorlath]] is waiting, unarmed, under a flag of truce.",
        },
        {
          t: "alt",
          label: "Vorlath’s monologue",
          chosen: 1,
          alts: [
            {
              name: "Gloating",
              src: "“You spared me. You will learn what mercy costs in a city like this.”",
            },
            {
              name: "Pleading",
              src: "“I have a daughter in the lower town. Let me take her out before the gate falls, and I will tell you where the powder is.”",
            },
            {
              name: "Silent",
              src: "He says nothing. He takes off his signet ring, sets it on the parapet, and walks away.",
            },
          ],
        },
        {
          t: "p",
          aud: ["mira"],
          src: "Ysolde recognises the ring: it is her brother’s.",
        },
        {
          t: "p",
          src: "If they follow him, go to the powder store. If not, the bells.",
        },
      ],
    },
    gate: {
      title: "The East Gate",
      kind: "scene",
      copies: "gate",
      children: [],
      blocks: [
        {
          t: "p",
          src: "On the fourteenth of Thawmonth the east gate fell, by treachery from within, and the Margrave’s men held the square until dawn.",
        },
      ],
    },

    /* ---- Tobi's in-game book: a look (S4), a GM-only passage and a passage for one player inside the same Chapter (S3) */
    "tr-ed": {
      title: "A Treatise on the Drowned Gods",
      kind: "edition",
      children: ["t1", "t2"],
      blocks: [],
    },
    t1: {
      title: "Of their names",
      kind: "chapter",
      children: [],
      blocks: [
        {
          t: "p",
          src: "Of [[the Drowned Gods]] the harbour folk will name but three, and those only at low tide.",
        },
        {
          t: "p",
          src: "The eldest is called the Weigher, for it is said she weighs the drowned against their sins.^[So says the fishwife at the north steps, who is not to be argued with.]",
        },
        {
          t: "p",
          aud: ["gm"],
          src: "I believe the Weigher is not asleep but buried, under the harbour mole, and that the Guild knows it.",
        },
        {
          t: "p",
          aud: ["mira"],
          src: "Ysolde alone has seen the Weigher’s mark: a scale cut into the mole’s third stone.",
        },
        { t: "p", src: "The second and third are named in the next chapter." },
      ],
    },
    t2: {
      title: "Of their worship",
      kind: "chapter",
      children: [],
      blocks: [
        {
          t: "p",
          src: "Worship was forbidden in 1290, which is to say it went indoors.",
        },
      ],
    },
  },
  /* every copy of a Scene (E3): where it is used and who can read it there */
  copies: {
    gate: [
      { where: "Session 12 (this copy)", node: "gate", who: ["you"] },
      {
        where: "Brother Aldric’s diary",
        who: ["table"],
        src: "On the fifteenth of Thawmonth, the night after the feast, the east gate was opened to us, and I thanked God for it, and for the silver.",
      },
      {
        where: "Handout for Mira",
        who: ["mira"],
        src: "On the fourteenth of Thawmonth the east gate fell. Ysolde’s brother was on the wall that night.",
      },
    ],
  },
  /* saved versions, newest first: the source of the whole chapter, footnotes included */
  history: {
    c2: [
      { at: "Now", who: "You", name: "", src: null },
      {
        at: "Today, 09:12",
        who: "You",
        name: "",
        src: "[[Taren Holt]] had his father’s hands and, people said, his mother’s silences. His eyes were grey as the flats at low tide.\n\nAt the landing, [[Wren]] was waiting with a lantern she did not need.\n\nThe ledger\n\nThe ledger was where it had always been, under the counter. The last entry was in his father’s hand, and it was not a fare.^[The Holts kept fares in chalk.]\n\nIt was a name: [[the Salt Guild]].",
      },
      {
        at: "Yesterday, 22:40",
        who: "You",
        name: "Before the ledger scene",
        src: "[[Taren Holt]] had his father’s hands and his mother’s silences. His eyes were green as the flats at low tide.\n\nAt the landing, [[Wren]] was waiting with a lantern.",
      },
      {
        at: "1 Dec, 18:05",
        who: "You",
        name: "",
        src: "Taren had his father’s hands.",
      },
    ],
  },
  /* the text on the server when another device saved first (D2) */
  theirs: {
    c2: 1,
    src: "At the landing, [[Wren]] was waiting with a lantern she did not need. She looked at him the way you look at a tide table.",
  },
  backlinks: {
    c2: [
      "Chapter 4, “The guild hall”",
      "Notes: Taren’s timeline",
      "Beings: Taren Holt",
    ],
  },
};
/* stable ids for blocks, as the real manuscript has */
(() => {
  let n = 0;
  for (const k in RW.nodes)
    RW.nodes[k].blocks.forEach((b) => {
      b.id = "b" + ++n;
    });
})();
