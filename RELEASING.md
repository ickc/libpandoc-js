# Releasing

Both packages have one version, SemVer and plain (`0.1.0`), tagged `vVERSION`. While
it is 0.x, a change that breaks the interface takes a new minor version.

A release is `libpandoc-wasm` and `libpandoc` on npm, and a GitHub release with the
changelog's entry. It needs [panir](https://github.com/ickc/panir) on npm, at a version
`packages/libpandoc/package.json` accepts: the workflow stops where it is not.

## One-time setup (needs the accounts)

- In the repository's settings, create the environment `npm` (optionally with required
  reviewers, to approve each release).
- npm's trusted publishing needs the packages to exist: publish the first version by hand.
  Take the artifact `packages` of a rehearsal, and `npm publish --access public` its
  `libpandoc-wasm-VERSION.tgz`, then its `libpandoc-VERSION.tgz`.
- Then in each package's settings on npm add a trusted publisher: GitHub Actions,
  `ickc/libpandoc-js`, workflow `release.yml`, environment `npm`.

## Each release

1. Set the version in `packages/libpandoc/package.json` (its own, and `libpandoc-wasm` among its
   `devDependencies`) and in `packages/libpandoc-wasm/package.json`, then `npm install`. Give
   `CHANGELOG.md` its entry, `## VERSION (date)`, which is the release's text. The first
   time, take "Not on npm yet" out of `README.md`. Commit, push; wait for CI.
2. Rehearse: run the "Release" workflow by hand (`gh workflow run release.yml`). It builds and
   checks everything, installs the packed files in an empty folder and runs them, and
   publishes nothing.
3. `git tag vVERSION && git push origin vVERSION`. The workflow checks the versions, runs CI,
   publishes to npm the files it has tried, then makes the GitHub release. A version npm
   already has, and a GitHub release that already exists, are left.
