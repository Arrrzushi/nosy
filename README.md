# Nosy

Can strangers see into your app? Nosy signs up as a stranger, tries to open other people's rows in a copy of your Amplify database, writes the fix, and tries again.

Live preview: https://preview-litu--nosy.amplify.app

Open the site and scroll to the clinic app. It is a made-up app with six patients. Nosy signs up as a stranger and gets 36 of its 42 private records, and you can open each patient and read what got out. Press "Fix it" and the stranger gets none.

## Why it exists

AI tools build a working app in an afternoon. The rules that keep one person's rows away from another person are easy to get wrong, and nothing looks broken when they are. The app works, the tests pass, and anyone with an account can read everything. In 2025 a security report (CVE-2025-48757) found more than 170 apps made with one AI builder that leaked this way.

Amplify Gen 3 gives every app a managed Postgres that the browser talks to directly. Row level security is the only thing between a stranger and the data. That is a good design, and it makes the rules worth testing.

## What makes it different

- It attacks, it does not read your code and guess. Every result is a real answer from a real Postgres.
- It follows chains. It adds itself to a family, then reads that family's lab results. It makes itself an admin, then reads the diary.
- It writes the fix by trying. Each change is run on the copy. Nosy keeps the smallest one that shuts the stranger out.
- It checks the owner too. A fix that locks people out of their own data is a bad fix, so Nosy tests what owners could do before and after, and tells you about anything lost.
- It is safe to run. It uses your migrations folder, not your live database. Your SQL never leaves the browser tab. Only a result in plain words is saved, and only when you ask.
- It keeps watch. Sign in, keep an app, and every check is added to its history. A build key lets your build send its result there too.

There are scanners for Supabase that look for similar mistakes. Nosy is built for the rules of Amplify Gen 3: text user ids, no default grants, row security on for new tables, and views that run as the caller. It ends with a migration file you can deploy.

## The nine mistakes it looks for

- Reading other people's rows, signed in or signed out.
- Lists (views) that skip the rules.
- Functions that run with the app's own powers and never ask who is calling.
- Adding yourself to someone else's group.
- Giving yourself a better role, plan or balance.
- Changing other people's rows.
- Deleting other people's rows.
- Writing in someone else's name.
- Editing lists that only you should edit.

## How it works

1. Nosy starts Postgres inside the browser with PGlite and sets it up like an Amplify Gen 3 backend, following the rules in the aws-amplify skill.
2. It runs your migrations in order, one transaction each, as a deploy does.
3. It moves in six made-up people and one stranger, with a row for each in every table.
4. It switches to the same roles the Data API uses and tries to get in. Every try is rolled back.
5. For each hole it tries fixes on the copy until one passes both checks: the stranger is out, and the owner keeps what they had.
6. It writes one migration, starts a new database, runs everything again with the fix, and attacks again.

There is no AI in the checking. The same app always gives the same answer.

## Run it

Node 22.18 or later.

    npm install
    npm start            the site with its own accounts and database, on http://127.0.0.1:4175
    npm run dev          opens on http://127.0.0.1:4175
    npm test
    npm run build

`npm start` needs no AWS account. `local/server.ts` answers the same addresses as Amplify's sign-in and Data API, with a real Postgres kept in `.local/` and the same `migrations/` folder that is deployed.

To check a public project, paste its GitHub address into the site. The browser reads its migrations folder.

On your own app, without the site:

    node cli/nosy.ts path/to/migrations
    node cli/nosy.ts path/to/migrations --fix
    node cli/nosy.ts path/to/migrations --public posts,prices
    NOSY_KEY=... node cli/nosy.ts path/to/migrations      adds the result to your app's history

It leaves with code 1 when a stranger can get in, so you can put it in front of a build.

## On Amplify

- `amplify.jsonc` holds the app. The site is static and Postgres keeps shared reports.
- `npm run build` runs Nosy on this project's own `migrations` folder first. If a stranger could get into Nosy's own database, the build stops.
- Shared reports hold the result in plain words, never your SQL. They open with a random link and clear after 90 days.

## What it can't see

- Server code, file storage, sign-in settings and passwords.
- Rules that depend on triggers when rows are deleted, because deletes are tried with triggers off.
- Intent. If everyone is meant to see a table, press "Everyone is meant to see this" and Nosy leaves it alone.
- Staff access. If staff should see everyone's rows, add a rule for them after the fix.
- Extensions other than pgcrypto, citext, pg_trgm and uuid-ossp.

A quiet result means these attacks failed. It does not mean an app is secure.

## What is not done yet

- The site runs on Amplify as a preview. Its own tables were checked there: a signed-out stranger is refused by every one. The copy that Nosy attacks follows Amplify's published rules, but its results have not yet been compared with a leaky app on a live Amplify database. That is the next step.
- Shared links work on Amplify. Accounts, history and build keys have been tested on the local server, through the real Amplify client, but not yet on Amplify itself.
- Nobody outside the project has tried it yet.

Sunday Clinic and the people in it are made up.

## Pictures

The window photos are by Joshua Rawson-Harris and Sarah Dao on Unsplash, under the Unsplash licence. The six patients do not exist. Their faces were made with Google Gemini.
