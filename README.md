# Multifactor demos

Small apps we built on [Multifactor](https://multifactor.com/developers), each with its code. A demo is an app like any other: it uses the public API and the TypeScript SDK ([`multifactor`](https://www.npmjs.com/package/multifactor)), with no special path through the product.

| Demo                                                                                    | Try it                                                                 | Code                              |
| --------------------------------------------------------------------------------------- | ---------------------------------------------------------------------- | --------------------------------- |
| Hacker News Upvote Digest: reads and summarizes the stories you upvoted on Hacker News. | [upvote-digest.multifactor.com](https://upvote-digest.multifactor.com) | [upvote-digest/](./upvote-digest) |

Every demo:

- asks for the least access its site has, for one hour, and the person sees both in the Multifactor window before they share;
- only reads;
- is a short script in plain code that drives a browser through the session: no model writes its result.

This repository is a copy of `apps/demos` in Multifactor's monorepo, made on each release. MIT licence.
