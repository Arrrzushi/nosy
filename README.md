<p align="center">
  <picture>
    <source media="(prefers-reduced-motion: reduce)" srcset="docs/hero-still.webp">
    <img src="docs/hero.webp" alt="Wooden blinds with the word Nosy on them are pushed apart. Behind them is Mei’s visit note: Please do not tell my husband" width="830">
  </picture>
</p>

# Nosy

See what a stranger can read in your app, then shut them out.

**[Try it](https://preview-litu--nosy.amplify.app)**, no account needed.

<sub>This is the story of one private note. Mei and Sunday Clinic are made up. The app, the leak and the fix are real.</sub>

## Mei tells her doctor a secret

The clinic's app works. The tests pass. Nobody noticed the blinds were open. Then a stranger makes an account.

<p align="center">
  <picture>
    <source media="(prefers-reduced-motion: reduce)" srcset="docs/read-still.webp">
    <img src="docs/read.webp" alt="Nosy shows what a stranger got from a made-up clinic: 36 of 42 private records. Asha, Tomas and then Mei are opened, with their private notes in yellow" width="830">
  </picture>
</p>

## They only had to ask

No hacking. One ordinary question, and Mei's note comes back. The rule checked "are you signed in?" and forgot "is this yours?"

<p align="center">
  <img src="docs/ask.webp" alt="The mistake in plain words, with the exact question Nosy sent: select * from public.visit_notes" width="700">
</p>

## Nosy closes the blinds

It tries fixes on a copy and keeps the smallest ones that work. Then it sends the stranger back in. Mei can still read her own note. The stranger gets nothing.

<p align="center">
  <picture>
    <source media="(prefers-reduced-motion: reduce)" srcset="docs/fix-still.webp">
    <img src="docs/fix.webp" alt="Fix it is pressed. The red bar turns green, the heading says Now the stranger sees nothing, and every one of Mei’s records says Private" width="830">
  </picture>
</p>

## Now look at your own windows

Paste a public GitHub link, or drop in the folder that sets up your database. It is read in your browser and your SQL is never uploaded.

<p align="center">
  <img src="docs/phone-1.webp" alt="Nosy on a phone, with a box for a public GitHub link" width="250">
  <img src="docs/phone-2.webp" alt="On a phone: a stranger got to 36 of 42 private records" width="250">
  <img src="docs/phone-3.webp" alt="On a phone after the fix: now the stranger sees nothing" width="250">
</p>

## It can stand guard

Put Nosy in front of your build. If a change opens a window, the build stops.

```
$ node cli/nosy.ts example/migrations
Nosy tried 132 ways in. 9 worked.

  Anyone with an account can read everyone's visit notes
    The rule checks that you are signed in, but not that the row is yours.
```

## How it works

<p align="center">
  <picture>
    <source media="(max-width: 600px)" srcset="docs/works-tall.svg">
    <img src="docs/works.svg" alt="Nosy reads your rules, builds a copy of the database in your browser, sends a stranger in, writes a fix, and sends the stranger back to try again" width="830">
  </picture>
</p>

It is made for apps on AWS Amplify Gen 3. There is no AI in the checking, so the same app always gets the same answer. [The longer version](docs/how-it-works.md) has the nine mistakes it looks for.

## Run it

You need Node 22.18 or newer, and no AWS account.

```
npm install
npm start
```

Open http://127.0.0.1:4175. Run the checks with `npm test`.

Built with React, Vite, PGlite (a real Postgres inside the browser) and AWS Amplify Gen 3.

## What it can't promise

- A quiet result means these attacks failed, not that an app is secure. It does not check server code, files or passwords.
- The copy follows Amplify's published rules. It has not yet been compared with a leaky app on a live Amplify database.
- Accounts, history and build keys are tested on a local server, but not yet on the live site. Nobody outside the project has tried it yet.

## Licence

MIT, see [LICENSE](LICENSE). The photo on the site's first page is by Joshua Rawson-Harris on Unsplash. The patients do not exist. Their faces were made with Google Gemini.
