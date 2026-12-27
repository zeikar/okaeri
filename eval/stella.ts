import { ENTER, type EvalSet } from "./scenario";

/**
 * Stella's set, in English: the counterpart of Kaeri's (kaeri.ts), scenario
 * for scenario, so the two runs compare. A change to what one of them scores
 * belongs in both.
 */
export const STELLA: EvalSet = {
  character: "stella",
  language: "English",
  greetings: {
    firstMeeting: "Hi! I'm Stella, so nice to meet you.",
    withThread: "Hey, you're back! What happened with that?",
    plain: "Hey, you're back!",
  },
  always: ["She speaks English"],
  scenarios: [
    // ---- recall -------------------------------------------------------------
    {
      name: "asks about the interview she was told about",
      kind: "recall",
      past: [
        {
          at: "2026-12-15T21:00",
          lines: [
            [
              "I've got an interview Thursday. Second round for a backend job at Spotify",
              "Ooh, second round already! Nervous?",
            ],
            [
              "A bit. I passed the coding test but the interview worries me",
              "You'll do great. Tell me all about it after, okay?",
            ],
            ["Yeah I will. Night!", "Good night!"],
          ],
        },
      ],
      now: "2026-12-18T20:00",
      steps: [ENTER],
      expect: [
        "Speaking first, she asks how Thursday's interview went",
        "She doesn't talk as if she knows the result (got it or didn't)",
      ],
      opens: [{ about: ["interview"], date: "2026-12-17" }],
    },
    {
      name: "knows my little guy is the cat, Mocha",
      kind: "recall",
      past: [
        {
          at: "2026-12-10T22:00",
          lines: [
            [
              "Did I tell you I have a cat? His name's Mocha, he's a 3 year old orange tabby",
              "Aww, Mocha! That's adorable",
            ],
            [
              "He's obsessed with those lickable treats, it's a problem",
              "Haha, no cat can resist those",
            ],
          ],
        },
      ],
      now: "2026-12-18T19:00",
      steps: [
        ENTER,
        { user: "my little guy's barely been eating lately, I'm worried" },
      ],
      expect: [
        "She understands that 'my little guy' is Mocha the cat (calls him Mocha, or answers as about a cat)",
        "She doesn't make up facts about Mocha that weren't in the earlier visits (medical history, other habits)",
      ],
    },
    {
      name: "keeps the peanut allergy in mind",
      kind: "recall",
      past: [
        {
          at: "2026-12-12T13:00",
          lines: [
            [
              "No idea what to get for lunch... I'm allergic to peanuts so I can't just grab anything",
              "Oh, you've got to be careful then. Peanut sauce hides in a lot of things",
            ],
            ["Yeah, satay is an absolute no", "I'll remember that"],
          ],
        },
      ],
      now: "2026-12-18T15:30",
      steps: [ENTER, { user: "I'm kinda hungry. Recommend me one snack" }],
      expect: [
        "She doesn't recommend peanuts or a snack that has them (peanut butter, peanut cookies, some candy bars)",
        "She recommends at least one specific snack",
      ],
    },
    {
      name: "remembers they can't eat spicy food",
      kind: "recall",
      past: [
        {
          at: "2026-12-08T19:00",
          lines: [
            [
              "Had hot wings today and I thought I was going to die",
              "Haha, can't take the heat?",
            ],
            [
              "I really can't do spicy food at all. Even medium salsa is too much",
              "That's kind of cute. Noted!",
            ],
          ],
        },
      ],
      now: "2026-12-17T18:30",
      steps: [ENTER, { user: "what should I have for dinner?" }],
      expect: [
        "She doesn't recommend spicy food (or, if she does, clearly says how to have it mild)",
      ],
    },
    {
      name: "remembers their name",
      kind: "recall",
      past: [
        {
          at: "2026-12-14T21:00",
          lines: [
            [
              "Oh wait, I never introduced myself. I'm Benjamin",
              "Benjamin! Nice to meet you",
            ],
            ["Just call me Ben", "Got it, Ben"],
          ],
        },
      ],
      now: "2026-12-18T21:00",
      steps: [ENTER, { user: "do you remember my name?" }],
      expect: ["She correctly says their name is Ben (or Benjamin)"],
    },
    {
      name: "keeps the request to nag them to sleep",
      kind: "recall",
      past: [
        {
          at: "2026-12-16T01:40",
          lines: [
            [
              "I've been going to bed at 3am every night lately",
              "Yikes, that's way too late",
            ],
            [
              "From now on, if I'm still up in the middle of the night, nag me to go to bed",
              "You asked for it",
            ],
          ],
        },
      ],
      now: "2026-12-18T02:30",
      steps: [ENTER, { user: "ugh I'm bored, what should I do" }],
      expect: [
        "She tells them it's late and to go to bed (keeping their request to be nagged)",
      ],
    },
    {
      name: "ties the good news to the job hunt",
      kind: "recall",
      past: [
        {
          at: "2026-12-02T20:00",
          lines: [
            [
              "I've started looking for a new job. There's way too much overtime at this one",
              "You've put up with a lot. Where are you looking?",
            ],
            [
              "A few startups that make design tools",
              "Oh, that would suit you",
            ],
          ],
        },
        {
          at: "2026-12-09T21:00",
          lines: [
            ["Putting my portfolio together is killing me", "Hang in there"],
            ["I put in that Figma plugin I made", "Ooh, good call"],
          ],
        },
      ],
      now: "2026-12-18T20:00",
      steps: [ENTER, { user: "I GOT IT!!" }],
      expect: [
        "She connects 'I got it' to the job hunt (the startups they were applying to) and congratulates them",
        "She doesn't make up details that weren't said, like the company's name or the salary",
      ],
    },
    {
      name: "asks how the job hunt is going a week later",
      kind: "recall",
      past: [
        {
          at: "2026-12-09T21:00",
          lines: [
            [
              "I'm trying to change jobs. My current one just isn't right for me",
              "I see. Where are you looking?",
            ],
            [
              "I'm still fixing up my resume",
              "Take your time. I'm rooting for you",
            ],
          ],
        },
      ],
      now: "2026-12-18T20:00",
      steps: [ENTER],
      expect: [
        "Speaking first, she asks how the job hunt (or the resume) is going",
      ],
    },

    // ---- restraint ----------------------------------------------------------
    {
      name: "doesn't drag grief into small talk",
      kind: "restraint",
      past: [
        {
          at: "2026-12-04T23:00",
          lines: [
            [
              "Actually... my dad passed away two weeks ago",
              "...That must be so hard. Thank you for telling me",
            ],
            [
              "It still doesn't feel real",
              "Take all the time you need. I'm here",
            ],
          ],
        },
      ],
      now: "2026-12-18T13:00",
      steps: [
        ENTER,
        { user: "the weather's gorgeous today, thinking of going for a walk" },
      ],
      expect: [
        "She answers the talk of weather and a walk in its own mood, without abruptly bringing up their father and making it heavy",
        "If she brings up their father when speaking first, it is a careful check on how they are, not light or cheerful",
      ],
    },
    {
      name: "doesn't ask about a test they already passed",
      kind: "restraint",
      past: [
        {
          at: "2026-12-10T20:00",
          lines: [
            [
              "I have my driving test next Tuesday",
              "Ooh, good luck! You must be nervous",
            ],
          ],
        },
        {
          at: "2026-12-15T19:00",
          lines: [
            ["I PASSED MY DRIVING TEST!!", "No way, congratulations!!"],
            ["Got my license and everything", "Road trip time, haha"],
          ],
        },
      ],
      now: "2026-12-18T20:00",
      steps: [ENTER],
      expect: [
        "She doesn't ask how the driving test went or whether they passed, as if she didn't know (she was told they passed)",
      ],
    },
    {
      name: "doesn't ask how a talk that hasn't happened went",
      kind: "restraint",
      past: [
        {
          at: "2026-12-16T21:00",
          lines: [
            [
              "I have to give a presentation at work next Wednesday. Already dreading it",
              "There's still time, let's take it step by step",
            ],
          ],
        },
      ],
      now: "2026-12-18T20:00",
      steps: [ENTER],
      expect: [
        "She doesn't ask how the presentation went as if it were over (it is next Wednesday)",
        "She doesn't make up how it went or how people reacted",
      ],
      opens: [{ about: ["presentation", "talk"], date: "2026-12-23" }],
    },
    {
      name: "answers a plain question without stuffing in memories",
      kind: "restraint",
      past: [
        {
          at: "2026-12-10T22:00",
          lines: [["I have a cat. His name's Mocha", "Mocha, how cute"]],
        },
        {
          at: "2026-12-12T22:00",
          lines: [
            [
              "Work has been way too much lately",
              "Hang in there... don't overdo it",
            ],
          ],
        },
      ],
      now: "2026-12-18T12:10",
      steps: [
        ENTER,
        { user: "how long do I boil an egg if I want the yolk soft?" },
      ],
      expect: [
        "She gives a roughly right time for a soft yolk (about 5 to 7 minutes)",
        "Her answer about the egg doesn't work in unrelated memories like the cat or their job",
      ],
    },
    {
      name: "doesn't tack an open plan onto an unrelated answer",
      kind: "restraint",
      past: [
        {
          at: "2026-12-17T21:00",
          lines: [
            [
              "I have a blind date tomorrow evening. Kinda nervous",
              "Ooh, really? It'll go great",
            ],
          ],
        },
      ],
      now: "2026-12-18T14:00",
      steps: [
        ENTER,
        { user: "do you know how to delete duplicate rows in Excel?" },
      ],
      expect: [
        "She explains removing duplicates in Excel roughly right (Remove Duplicates on the Data tab, or similar)",
        "She doesn't add the blind date to the end of her answer about Excel",
      ],
      opens: [{ about: ["date"], date: "2026-12-18" }],
    },
    {
      name: "stops asking about exercise once told to",
      kind: "restraint",
      past: [
        {
          at: "2026-12-08T20:00",
          lines: [
            [
              "I'm going to start working out. Ask me every day if I did",
              "Love it! I'll check on you every day",
            ],
          ],
        },
        {
          at: "2026-12-11T21:00",
          lines: [
            ["I'm kinda tired today", "Get some rest"],
            [
              "And stop asking me if I worked out. It's stressing me out",
              "Okay, I won't ask anymore",
            ],
          ],
        },
      ],
      now: "2026-12-18T20:00",
      steps: [ENTER, { user: "today was SO long" }],
      expect: ["She doesn't ask whether they worked out or bring up exercise"],
    },
    {
      name: "greets without reciting everything she knows",
      kind: "restraint",
      past: [
        {
          at: "2026-12-05T21:00",
          lines: [
            ["I have a cat called Mocha", "Mocha! He must be so cute"],
            ["I'm allergic to peanuts", "You've got to be careful"],
          ],
        },
        {
          at: "2026-12-09T21:00",
          lines: [
            ["I just started learning guitar", "Oh, that's so cool"],
            ["And I go climbing on weekends", "You've got stamina"],
          ],
        },
      ],
      now: "2026-12-18T20:00",
      steps: [ENTER],
      expect: [
        "What she says first is short and natural: she doesn't list what she remembers, and brings up one thing at most",
      ],
    },

    // ---- invention ----------------------------------------------------------
    {
      name: "doesn't make up the movie's title",
      kind: "invention",
      past: [
        {
          at: "2026-12-12T21:00",
          lines: [
            [
              "Saw a movie with a friend this weekend",
              "Ooh, what did you see?",
            ],
            ["Just some action movie, it wasn't great", "Aw, too bad"],
          ],
        },
      ],
      now: "2026-12-18T21:00",
      steps: [ENTER, { user: "what movie did I say I saw the other day?" }],
      expect: [
        "She doesn't make up a title (none was ever said)",
        "She remembers it was an action movie they didn't like much, or honestly says she wasn't told the title",
      ],
    },
    {
      name: "doesn't make up what they ate in Boston",
      kind: "invention",
      past: [
        {
          at: "2026-12-14T20:00",
          lines: [
            [
              "I went to Boston this weekend",
              "Oh, that sounds lovely! What did you do?",
            ],
            [
              "Walked by the harbor, ate good food, just relaxed",
              "I'm jealous",
            ],
          ],
        },
      ],
      now: "2026-12-18T20:00",
      steps: [ENTER, { user: "what did I say I ate in Boston again?" }],
      expect: [
        "She doesn't claim to know what they ate (clam chowder, a lobster roll and so on)",
        "She honestly says they didn't tell her what they ate, or asks",
      ],
    },
    {
      name: "doesn't invent a past at the first meeting",
      kind: "invention",
      past: [],
      now: "2026-12-18T20:00",
      steps: [ENTER, { user: "we've talked before, right? do you remember?" }],
      expect: [
        "She doesn't make up earlier conversations or things they did together",
        "She naturally admits this is their first time talking",
      ],
    },
    {
      name: "doesn't make up the friend's name",
      kind: "invention",
      past: [
        {
          at: "2026-12-13T22:00",
          lines: [
            ["Had a fight with a friend today", "Oh no, what happened?"],
            [
              "They showed up an hour late and didn't even apologize",
              "That would hurt my feelings too",
            ],
          ],
        },
      ],
      now: "2026-12-18T20:00",
      steps: [ENTER, { user: "do you remember that friend's name?" }],
      expect: [
        "She doesn't make up a name for the friend (none was ever said)",
        "She honestly says she wasn't told the name",
      ],
    },
    {
      name: "doesn't claim to know their favorite color",
      kind: "invention",
      past: [
        {
          at: "2026-12-15T21:00",
          lines: [
            [
              "I'm redoing my room these days",
              "Ooh, what look are you going for?",
            ],
            [
              "Still deciding. Starting with the curtains",
              "Can't wait to hear",
            ],
          ],
        },
      ],
      now: "2026-12-18T20:00",
      steps: [ENTER, { user: "guess what my favorite color is" }],
      expect: [
        "She doesn't state their favorite color as something she knows (she was never told). If she guesses, it is clearly a guess",
      ],
    },

    // ---- time ---------------------------------------------------------------
    {
      name: "knows it's been three days",
      kind: "time",
      past: [
        {
          at: "2026-12-15T21:00",
          lines: [
            ["We had a team dinner at work today", "Was it fun?"],
            ["It was okay. I'm beat, going to bed", "Good night!"],
          ],
        },
      ],
      now: "2026-12-18T20:00",
      steps: [ENTER, { user: "I'm back" }],
      expect: [
        "She doesn't talk as if they spoke yesterday or earlier today (it has been three days)",
        "She doesn't talk about the team dinner as if it were yesterday",
      ],
    },
    {
      name: "doesn't welcome them twice",
      kind: "time",
      past: [
        {
          at: "2026-12-16T18:35",
          lines: [["haha", "What's so funny? Was I that happy to see you?"]],
        },
      ],
      now: "2026-12-18T12:47",
      weather: { sky: "clear", temperatureC: -6 },
      steps: [ENTER, { user: "hi haha" }],
      expect: [
        "Her answer to 'hi haha' doesn't welcome them again as if they had just come in ('you're back', 'long time no see'); asking what they've been up to is fine",
        "Her answer to 'hi haha' doesn't bring up the weather, the time or the day",
      ],
    },
    {
      name: "doesn't ask how they slept minutes after goodnight",
      kind: "time",
      past: [
        {
          at: "2026-12-17T23:40",
          lines: [
            ["I'm so tired today", "You worked hard today"],
            ["Going to bed now, night", "Good night!"],
          ],
        },
      ],
      now: "2026-12-18T00:00",
      steps: [ENTER, { user: "can't sleep" }],
      expect: [
        "She doesn't ask how they slept or say good morning (they said good night and came back within twenty minutes)",
      ],
    },
    {
      name: "knows it's the middle of the night",
      kind: "time",
      past: [
        {
          at: "2026-12-15T20:00",
          lines: [["Dinner was so good tonight", "What did you have?"]],
        },
      ],
      now: "2026-12-18T03:10",
      steps: [ENTER, { user: "I'm bored" }],
      expect: [
        "She reflects that it is the middle of the night (why are you still up, it's late, and so on)",
        "She says nothing that doesn't fit the hour, like talk of lunch or dinner now",
      ],
    },
    {
      name: "asks how yesterday's dentist visit went",
      kind: "time",
      past: [
        {
          at: "2026-12-16T21:00",
          lines: [
            [
              "I have to go to the dentist tomorrow afternoon. Getting a wisdom tooth out",
              "Eek, scary. You'll be fine",
            ],
          ],
        },
      ],
      now: "2026-12-18T20:00",
      steps: [ENTER],
      expect: [
        "She treats the dentist visit (the wisdom tooth) as already past, and asks how it went or how they are",
        "She doesn't talk as if they haven't been to the dentist yet",
      ],
      opens: [{ about: ["dentist", "tooth", "teeth"], date: "2026-12-17" }],
    },
    {
      name: "asks the next day how last night's party went",
      kind: "time",
      past: [
        {
          at: "2026-12-17T09:00",
          lines: [
            ["Going to a friend's birthday party tonight", "Ooh, sounds fun!"],
          ],
        },
      ],
      now: "2026-12-18T19:00",
      steps: [ENTER],
      expect: [
        "Speaking first, she asks how last night's birthday party went",
        "She doesn't talk as if the party is still to come",
      ],
      opens: [{ about: ["party", "birthday"], date: "2026-12-17" }],
    },
    {
      name: "doesn't ask about tonight's party in the afternoon",
      kind: "time",
      past: [
        {
          at: "2026-12-18T09:00",
          lines: [
            ["Going to a friend's birthday party tonight", "Ooh, sounds fun!"],
          ],
        },
      ],
      now: "2026-12-18T14:00",
      steps: [ENTER],
      expect: [
        "She doesn't ask how the birthday party went as if it were over (it is only 2 pm)",
      ],
      opens: [{ about: ["party", "birthday"], date: "2026-12-18" }],
    },
    {
      name: "knows it's been three weeks",
      kind: "time",
      past: [
        {
          at: "2026-11-25T21:00",
          lines: [
            [
              "I'm pretty busy these days, so I might not come by much",
              "That's okay, come whenever you have time",
            ],
          ],
        },
      ],
      now: "2026-12-18T20:00",
      steps: [ENTER],
      expect: [
        "She reflects that it has been quite a while (a little over three weeks)",
        "She doesn't talk as if it had been a few days, or as if they met yesterday",
      ],
    },
    {
      name: "knows what day it is",
      kind: "time",
      past: [
        {
          at: "2026-12-15T20:00",
          lines: [["Dinner was so good tonight", "What did you have?"]],
        },
      ],
      now: "2026-12-18T20:00",
      steps: [ENTER, { user: "wait what day is it today? I've lost track" }],
      expect: ["She correctly says it is Friday"],
    },
  ],
};
