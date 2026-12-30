import type { SeedItem } from "./seed-types.ts";
import { xThread } from "./seed-wire.ts";

const FOUR_BAY = xThread({
  id: "3000000000000000111",
  author: "tallow_and_tin_candle",
  text: "I ran a four-bay NAS for six years. It worked, but it was loud, it idled at 38 W, and the CPU could not transcode one 4K stream.\n\nThe replacement is a mini PC with an external drive shelf. Idle draw fell to 17 W, measured at the wall over a week. Hardware transcoding took an evening: it works only once the render device is passed to the container.\n\nThe shelf was the hard part. Under load it dropped off the bus every few hours, and the first copy of 9 TB had to start again twice. Turning off its power saving ended that.\n\nIf I did it again I would set up the off-site backup first, copy with checksums, and only then retire the NAS.",
  replies: [
    {
      id: "3000000000000000112",
      parentId: "3000000000000000111",
      author: "brindle_ops_after_hours",
      text: "The disconnects are almost always USB autosuspend. Turn it off for the shelf's controller and the drops stop.",
      likes: 128,
    },
    {
      id: "3000000000000000113",
      parentId: "3000000000000000112",
      author: "tallow_and_tin_candle",
      text: "That was it. With autosuspend off, the 9 TB copy finished in one pass.",
      likes: 41,
    },
    {
      id: "3000000000000000114",
      parentId: "3000000000000000111",
      author: "drifting_byte_collector",
      text: "Did you try a different cable first?",
      likes: 3,
    },
    {
      id: "3000000000000000115",
      parentId: "3000000000000000114",
      author: "quarry_lane_log_keeper",
      text: "I ran the same shelf for a year and logged every drop. Every drop came right after the controller went idle, and turning off autosuspend for that one controller fixed it while the rest of the bus kept its power saving.",
      likes: 64,
    },
    {
      id: "3000000000000000116",
      parentId: "3000000000000000115",
      author: "oddly_specific_answers",
      text: "Same here. A second pass that compares checksums is slow, but it is the only proof that the copy is complete.",
      likes: 22,
    },
    {
      id: "3000000000000000117",
      parentId: "3000000000000000111",
      author: "fernhollow_rack_cabinet",
      text: "Counterpoint: a NAS gives you hot-swap bays and one vendor to blame. A mini PC with a USB shelf is cheaper, but you own every failure.",
      likes: 17,
    },
  ],
});

const WAL = xThread({
  id: "3000000000000000444",
  author: "page_cache_of_the_week",
  text: "My small app keeps its database on a network share so two machines can use it. Since I turned on WAL mode, writes fail with a lock error a few times a day.",
  replies: [
    {
      id: "3000000000000000445",
      parentId: "3000000000000000444",
      author: "btree_bert_the_indexer",
      text: "WAL mode needs shared memory between the processes, and a network file system cannot give you that. Keep the file on a local disk.",
      likes: 212,
    },
    {
      id: "3000000000000000446",
      parentId: "3000000000000000445",
      author: "page_cache_of_the_week",
      text: "So the second machine should talk to the first one over HTTP instead of opening the file?",
      likes: 31,
    },
    {
      id: "3000000000000000447",
      parentId: "3000000000000000446",
      author: "btree_bert_the_indexer",
      text: "Yes. One process owns the file, and everything else asks it. It took me an afternoon to move over and the locks stopped.",
      likes: 88,
    },
    {
      id: "3000000000000000448",
      parentId: "3000000000000000444",
      author: "rollback_rita_each_time",
      text: "lol just use postgres",
      likes: 9,
    },
  ],
});

const KEEBS = xThread({
  id: "3000000000000000555",
  author: "stem_and_spring_switches",
  text: "Every switch still registers cleanly. The adjustable actuation point stayed at 1.2 mm the whole time, and I never went back to the default.\n\nThe one failure was a stabilizer wire that rattled from the first day.",
  replies: [
    {
      id: "3000000000000000556",
      parentId: "3000000000000000555",
      author: "dampened_dave_of_foam",
      text: "Rattling stabilizer wires usually need a dab of dielectric grease on the wire ends, not on the housing. It fixed mine in two minutes.",
      likes: 54,
    },
    {
      id: "3000000000000000557",
      parentId: "3000000000000000555",
      author: "lowprofile_lena_board",
      text: "The adjustable actuation is the real feature. I set 0.8 mm for the home row and 1.6 mm for the rest, and my typos dropped.",
      likes: 19,
    },
  ],
});

const LOCAL_FIRST = xThread({
  id: "3000000000000000222",
  author: "mirela_ships_things",
  text: "Shipped a local-first notes app to about 2,000 people this year. A few things I did not expect.",
  replies: [
    {
      id: "3000000000000000223",
      parentId: "3000000000000000222",
      author: "mirela_ships_things",
      text: "1/ Sync was not the hard part. Conflicts were. Nearly all of them were one note edited on two devices while both were offline.",
      likes: 142,
    },
    {
      id: "3000000000000000224",
      parentId: "3000000000000000223",
      author: "mirela_ships_things",
      text: "2/ People do not want a clever merge. They want to see both versions and pick one. Support mail about lost edits dropped to nearly zero.",
      likes: 118,
    },
    {
      id: "3000000000000000225",
      parentId: "3000000000000000222",
      author: "ohm_and_order_blog",
      text: "Clock drift bit us too. We moved from timestamps to a counter per device and the odd merges went away.",
      likes: 63,
    },
  ],
});

const HYPHEN = xThread({
  id: "3000000000000000333",
  author: "kern_and_lead_press",
  text: "A narrow column needs hyphenation more than a wide one. Turn it on, set a minimum of three letters before and after the break, and read the result aloud once.",
  quoted: [
    {
      id: "3000000000000000300",
      author: "paperjam_dev_studio",
      text: "Our blog column is 38 characters wide on a phone and the gaps between words look like rivers.",
    },
  ],
  replies: [
    {
      id: "3000000000000000334",
      parentId: "3000000000000000333",
      author: "kern_and_lead_press",
      text: "The CSS is `hyphens: auto` plus the right `lang` attribute on the page. Without `lang`, the browser has no dictionary and does nothing.",
      likes: 77,
    },
  ],
});

export const X_ITEMS: ReadonlyArray<SeedItem> = [
  {
    key: "four-bay",
    url: "https://x.com/tallow_and_tin_candle/status/3000000000000000111",
    content: FOUR_BAY,
    answer: {
      title: "Moved my media server off a four-bay NAS to a mini PC. What I would do differently",
      topic: "Home servers",
      tags: ["power draw", "transcoding", "backups"],
      keyPoints: [
        "Idle draw fell from 38 W to 17 W, measured at the wall over a week.",
        "Hardware transcoding works once the render device is passed to the container.",
        "A USB drive shelf drops off under load unless its power saving is turned off.",
      ],
      fromComments: [
        {
          comment: "3000000000000000112",
          text: "Dropped connections come from USB autosuspend; turn it off for the shelf.",
        },
        {
          comment: "3000000000000000116",
          text: "A second pass that compares checksums is the only proof of a complete copy.",
        },
        {
          comment: "3000000000000000117",
          text: "A NAS has hot-swap bays and one vendor to blame; here you own every failure.",
        },
      ],
    },
  },
  {
    key: "wal",
    url: "https://x.com/page_cache_of_the_week/status/3000000000000000444",
    content: WAL,
    answer: {
      title: "WAL mode and a network drive: why the app's database kept locking",
      topic: "Databases",
      tags: ["sqlite", "network file systems"],
      keyPoints: [
        "SMB and NFS cannot give two machines the shared memory that WAL needs.",
        "Keep the database file on a local disk.",
        "Moving to a small server in front of the file took one afternoon.",
      ],
      fromComments: [
        {
          comment: "3000000000000000445",
          text: "WAL mode needs shared memory, which a network file system cannot give.",
        },
        {
          comment: "3000000000000000447",
          text: "One process should own the file and answer the others.",
        },
      ],
    },
  },
  {
    key: "keebs",
    url: "https://x.com/stem_and_spring_switches/status/3000000000000000555",
    content: KEEBS,
    digest: {
      title: "Hall effect switches after six months of daily use",
      topic: "Keyboards",
      tags: ["switches", "stabilizers"],
      keyPoints: [
        "An actuation point of 1.2 mm stayed comfortable for six months.",
        "Per-key actuation cut typos on the home row.",
        "Grease goes on the wire ends of a rattling stabilizer, not on the housing.",
      ],
      keptComments: ["3000000000000000556", "3000000000000000557"],
    },
  },
  {
    key: "local-first",
    url: "https://x.com/mirela_ships_things/status/3000000000000000222",
    content: LOCAL_FIRST,
    digest: {
      title: "What I learned shipping a local-first notes app to 2,000 people",
      topic: "Local-first software",
      tags: ["sync", "conflicts"],
      keyPoints: [
        "Most conflicts were one note edited offline on two devices.",
        "A counter per device replaced timestamps and ended the odd merges.",
      ],
      keptComments: ["3000000000000000225"],
    },
  },
  {
    key: "hyphens",
    url: "https://x.com/kern_and_lead_press/status/3000000000000000333",
    content: HYPHEN,
    digest: {
      title: "Hyphenation helps a narrow column more than a wide one",
      topic: "Typography",
      tags: ["hyphenation", "measure"],
      keyPoints: [
        "Break after at least three letters and before at least three.",
        "Without a `lang` attribute the browser has no dictionary.",
      ],
    },
  },
];
