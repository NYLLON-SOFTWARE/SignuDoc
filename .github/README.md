# SignuDoc on Cloudflare Workers (fork)

> **This is an unofficial fork of
> [NYLLON-SOFTWARE/SignuDoc](https://github.com/NYLLON-SOFTWARE/SignuDoc).**
> It is not affiliated with or supported by the SignuDoc project. For
> SignuDoc itself, on Vercel or your own server, use the upstream
> repository.

[SignuDoc](https://github.com/NYLLON-SOFTWARE/SignuDoc) is an open source
e-signature app: upload a PDF, place fields, send signing links, and keep the
sealed, signed copy with its audit certificate. See [its README](../README.md)
for what it does.

This fork is a proof of concept that runs SignuDoc natively on
[Cloudflare Workers](https://developers.cloudflare.com/workers/), through the
[OpenNext Cloudflare adapter](https://opennext.js.org/cloudflare):

- files in **R2**, instead of Vercel Blob or local disk;
- Postgres through **Hyperdrive**;
- scheduled jobs on **Cron Triggers**, instead of Vercel Cron.

The same code still builds and runs on Vercel and as a plain Node server.
It is **experimental**: read
[What is not done](../docs/cloudflare-workers.md#what-is-not-done) before
relying on it.

## Getting started

- [docs/cloudflare-workers.md](../docs/cloudflare-workers.md): how it works,
  the one-time Cloudflare setup, and what has been tested.
- [docs/fork-maintenance.md](../docs/fork-maintenance.md): how the fork
  follows upstream, and how to run [your own
  instance](../docs/fork-maintenance.md#your-own-instance) from its releases.

## Branches and releases

- **`cloudflare`** (the default branch): upstream SignuDoc plus the Workers
  target. Each upstream release is merged into it.
- **`main`**: an unchanged copy of upstream's `main`.
- **Releases** are tags on `cloudflare` named
  `v<upstream version>-workers.<n>`, such as `v0.9.3-workers.1`: the upstream
  release they include, and this fork's revision of it.

A workflow builds the Worker and runs the end-to-end suite against upstream's
`main` every day, so a change upstream that breaks the Worker shows up within
a day.

## Issues

Report problems with running on Workers here. Report problems with SignuDoc
itself [upstream](https://github.com/NYLLON-SOFTWARE/SignuDoc/issues), once
you have checked they happen there too.

## License

MIT, as upstream. See [LICENSE](../LICENSE).
