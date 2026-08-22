# LookAway

A calm, privacy-first eye-care companion for long screen sessions.

> **Status:** under construction. This README is filled in properly in Phase 12; see
> [SPEC.md](SPEC.md) for the full build specification and [DECISIONS.md](DECISIONS.md) for the
> architectural record.

## Development

```bash
npm install
npm run dev
```

## Scripts

| Script              | What it does                                  |
| ------------------- | --------------------------------------------- |
| `npm run dev`       | Runs the app with hot reload                  |
| `npm run build`     | Builds main, preload and renderer into `out/` |
| `npm run typecheck` | Type-checks the Node and web projects         |
| `npm run lint`      | Lints every source file                       |
| `npm test`          | Runs the unit and integration suites          |
| `npm run test:e2e`  | Runs the Playwright end-to-end suite          |
| `npm run dist:win`  | Builds the Windows installer                  |

## License

MIT — see [LICENSE](LICENSE).
