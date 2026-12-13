# Footer segments

Other Pi extensions can add text to the right of the path line. A segment is a status key with the `path-bar:` prefix:

```ts
ctx.ui.setStatus("path-bar:net", theme.fg("dim", "⌁"));
ctx.ui.setStatus("path-bar:net", undefined); // remove it
```

- An id uses `a-z`, `0-9`, `.`, `_`, and `-`, starts with a letter or digit, and is 1 to 32 characters long. Uppercase is not accepted.
- Unrecognized keys and invalid ids stay in the status line below the path. In Minimal mode, recognized `billion-context` usage moves to the upper-left telemetry block rather than a segment on the right.
- The text stays on one line: `\r`, `\n`, and `\t` become spaces.
- The extension keeps its own colors. Only the separators are dim.
- Calling `setStatus` with `undefined` removes the segment.

## Order

`resolveOrder()` in `src/segments.ts` builds the row, left to right:

1. Ids from `segments` in the config file, in that order. `clock` is the built-in local time.
2. Registered ids missing from `segments`, sorted by id, inserted left of `clock`.
3. `clock` appended last when the config does not list it.

Configured ids that no extension registered are kept in the config, so uninstalling an extension does not lose the order.

## Dropping & hiding

When the row does not fit, the rightmost segment is dropped, then the row is measured again (in Minimal mode, dropped slots fold into a `+N` badge). Order decides priority: a segment moved to the left survives longer.

In **Footer order**, press `Space` to hide an item or `<` / `>` (or `,` / `.`) to move it. The menu lists `clock` and active `path-bar:<id>` segments. Minimal mode also lists active built-in adapters (`pi-usage`, `pi-usage-token-status`, `usage`, `pi-usage-bars`, `provider-usage`, `quota`, `ponytail`, `ssh`, `preset`, `debug-provider`, `pi-lens-lsp`, `subagents`, `background-tasks`). The classic footer leaves their original statuses below the path. Pi's native footer does not offer this menu. Inactive items keep their saved order and visibility but do not appear in the menu.

In Minimal mode, explicit `path-bar:<id>` registrations take precedence over built-in adapters with the same id and suppress the legacy status (for example, `path-bar:quota` overrides `00-quota`). Hidden ids are saved in `hiddenSegments`. A hidden adapter does not fall back to the status line.

Built-in usage adapters cover `@kaishin/pi-usage` (`pi-usage`, `pi-usage-token-status`), `@narumitw/pi-usage` (`usage`), `@hk_net/pi-usage-bars` (`pi-usage-bars`), `@sreetej510/pi-usage` / `@subaud-tools/pi-usage` (`provider-usage`), and `@cad0p/pi-usage` (`quota`). `@tmustier/pi-usage-extension` only opens a `/usage` dialog and does not call `setStatus`, so no adapter is needed.

### Activity adapters

| Extension | Slot | Example |
| --- | --- | --- |
| `pi-lens` | `pi-lens-lsp` | `LSP ✓ ✗` shows both active and failed servers without their names. `LSP –` means inactive. The separate issues status is unchanged. |
| `@tintinweb/pi-subagents` | `subagents` | `AG 2+1q` means two running and one queued. The unscoped `pi-subagents` package is not adapted. |
| `pi-background-tasks` | `background-tasks` | `BG 2▶ 1✓ /bg-clear` means two running and one done. Failures, stops, update notices, and unrecognized formats stay below the editor. Use `/tasks` for details. |

## Files

| File | Role |
| --- | --- |
| `src/segments.ts` | Key grammar, three-tier status classification, built-in adapters, `resolveOrder()` |
| `src/minimal.ts` | Minimal border formatters, `+N` slot packing, and `MinimalEditor` |
| `src/index.ts` | Standard footer, Minimal footer, and editor lifecycle |
| `src/settings.ts` | Settings menu and Footer order / visibility screen |
