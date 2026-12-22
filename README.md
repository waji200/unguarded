# unguarded

**Finds the server actions and API routes in your Next.js app that never check who is calling.**

![unguarded listing the actions of an app that change data without checking who is calling](assets/demo.svg)

```sh
npx github:waji200/unguarded
```

Run it in your project. It reads your source, sends nothing anywhere and changes nothing.

## Why

A server action looks like a function you call from a button. It's also a public address that anyone can send a request to, without opening your page first. So this protects the page, and not the action:

```tsx
export default async function Admin() {
  await requireAdmin()

  async function deleteEverything() {
    'use server'
    await db.booking.deleteMany({})   // anyone can run this
  }
```

[The Next.js docs](https://nextjs.org/docs/app/guides/data-security) say to check inside every action. This tells you where you didn't.

## What it looks at

It follows each action and route through the functions it calls, and notes two things: does anything check who is calling, and what does it do?

| | |
| --- | --- |
| **Anyone can call these** | They write or delete data, send messages, move money or spend AI credits, with no check on the way |
| **These ask and ignore the answer** | `const session = await auth()`, and then `session` is never used |
| **Anyone can read through these** | Fine for public data |
| **These leave it to row level security** | They use Supabase as the visitor. [whosees](https://github.com/waji200/whosees) tests whether your policies hold |

## In CI

```sh
npx --yes github:waji200/unguarded --strict
```

exits with 1 when something in the first two groups turns up.

## It goes by names

Checks are recognised by what they're called: `auth()`, `getUser()`, `requireAdmin()`, `verifySession()`, wrappers like `withAuth()` or `authedAction`, a header compared with a secret, and [the rest of this list](src/names.js). If yours has another name:

```sh
npx github:waji200/unguarded --guard loadActor --guard "ensure*"
```

That also means two things it can't do. It doesn't know whether a check is *right*: an action that makes sure you're signed in and then deletes someone else's order counts as checked. And a database client with an unusual name may be missed. `--all` shows what it made of every action, so you can look it over.

The list of actions was compared with the one `next build` 16 writes for the [test app](test/fixtures/guest-house), and matched.

Want someone to lock these down in your app? [Hire me on Upwork](https://www.upwork.com/freelancers/~01bb8851350d60c242).

MIT © Wajahat Baig
