import type { ExtensionContext } from "@earendil-works/pi-coding-agent";
import { getSettingsListTheme } from "@earendil-works/pi-coding-agent";
import { Container, SettingsList, Text, isKeyRelease, matchesKey, parseKey, truncateToWidth, type SettingItem } from "@earendil-works/pi-tui";
import { aliasName, folderPath, setAlias, type Config, type FolderAlias, type PathMode } from "./config.ts";
import { CLOCK, classifyStatuses, resolveOrder } from "./segments.ts";

type Save = (change: (config: Config) => void, reinstall?: boolean) => boolean;
const modes: Record<PathMode, string> = { short: "Short", auto: "Auto", full: "Full", native: "Native footer" };
const switches = ["On", "Off"];

/** Keys that move the selected segment: ,< and .> as well as the plain characters. */
const MOVE = /^(?:shift\+)?([<>,.])$/;

const footerSlots = (config: Config, statuses: ReadonlyMap<string, string>) =>
  classifyStatuses(statuses, config.minimal ? undefined : []).slots;

async function editOrder(ctx: ExtensionContext, config: Config, save: Save, statuses: ReadonlyMap<string, string>) {
  const slots = footerSlots(config, statuses);
  const visible = new Set([CLOCK, ...slots.keys()]);
  const hidden = new Set(config.hiddenSegments);
  // Keep inactive ids in the saved order without listing them in the menu.
  let list = resolveOrder(config.segments, new Set([...visible, ...config.segments]));
  const rows = () => list.filter((id) => visible.has(id));
  let cursor = rows().indexOf(CLOCK);
  const moveTo = (items: string[], target: number) => {
    if (target < 0 || target >= items.length) return;
    const next = [...list];
    const i = next.indexOf(items[cursor]);
    const j = next.indexOf(items[target]);
    [next[i], next[j]] = [next[j], next[i]];
    // The footers read the new config on render; no reinstall is needed.
    if (save((config) => { config.segments = next; }, false)) { list = next; cursor = target; }
  };
  await ctx.ui.custom<void>((tui, theme, _kb, done) => {
    const container = new Container();
    const label = (id: string) => {
      const isHidden = hidden.has(id);
      const marker = isHidden ? "○" : "●";
      const entry = slots.get(id);
      const preview = id === CLOCK ? "time" : truncateToWidth(entry!.text, 24, "…");
      const tags: string[] = [];
      if (entry?.source === "adapted") tags.push("adapted");
      if (isHidden) tags.push("hidden");
      const tagText = tags.length ? ` (${tags.join(", ")})` : "";
      return `${marker} ${id}   ${preview}${tagText}`;
    };
    return {
      render: (width: number) => {
        container.clear();
        container.addChild(new Text(theme.fg("accent", theme.bold("Footer order & visibility")), 0, 1));
        for (const [index, id] of rows().entries()) {
          const line = (index === cursor ? "▸ " : "  ") + label(id);
          const styled = index === cursor
            ? theme.fg("accent", line)
            : hidden.has(id)
              ? theme.fg("dim", line)
              : line;
          container.addChild(new Text(styled, 1, 0));
        }
        container.addChild(new Text(theme.fg("dim", "< / >  move    space  show/hide    enter / esc  close"), 0, 1));
        return container.render(width);
      },
      invalidate: () => container.invalidate(),
      handleInput: (input: string) => {
        if (isKeyRelease(input)) return;
        const items = rows();
        const move = MOVE.exec(parseKey(input) ?? "")?.[1];
        if (matchesKey(input, "up")) cursor = Math.max(0, cursor - 1);
        else if (matchesKey(input, "down")) cursor = Math.min(items.length - 1, cursor + 1);
        else if (move === "<" || move === ",") moveTo(items, cursor - 1);
        else if (move === ">" || move === ".") moveTo(items, cursor + 1);
        else if (matchesKey(input, "space") || input === " ") {
          const target = items[cursor];
          const hide = !hidden.has(target);
          if (save((config) => {
            const next = new Set(config.hiddenSegments);
            if (hide) next.add(target);
            else next.delete(target);
            config.hiddenSegments = [...next];
          }, false)) {
            if (hide) hidden.add(target);
            else hidden.delete(target);
          }
        } else if (matchesKey(input, "enter") || matchesKey(input, "escape")) { done(); return; }
        tui.requestRender();
      },
    };
  });
}

async function editAlias(ctx: ExtensionContext, save: Save, previous?: FolderAlias) {
  const pathInput = await ctx.ui.input(previous ? "Folder path (leave blank to keep the current value)" : "Folder path (blank: current directory; or enter an absolute or ~/ path)", previous?.path ?? ctx.sessionManager.getCwd());
  if (pathInput === undefined) return;
  const path = folderPath(pathInput.trim() ? pathInput : previous?.path ?? ctx.sessionManager.getCwd());
  const nameInput = await ctx.ui.input(previous ? "Alias name (leave blank to keep the current value)" : "Alias name", previous?.name ?? "e.g. Projects");
  if (nameInput === undefined) return;
  const name = aliasName(previous && !nameInput.trim() ? previous.name : nameInput);
  if (save((config) => setAlias(config, { path, name }, previous?.path))) ctx.ui.notify("Folder alias saved", "info");
}

export async function openSettings(ctx: ExtensionContext, get: () => Config, save: Save, statuses: () => ReadonlyMap<string, string> = () => new Map()) {
  let selected = "mode";
  while (true) {
    const action = await ctx.ui.custom<string | undefined>((tui, theme, _kb, done) => {
      const container = new Container();
      const buildList = (): SettingsList => {
        const config = get();
        const slots = footerSlots(config, statuses());
        const totalSegments = new Set([CLOCK, ...slots.keys()]).size;
        const hiddenCount = config.hiddenSegments.filter((id) => id === CLOCK || slots.has(id)).length;
        const orderSummary = hiddenCount > 0 ? `${totalSegments} segments (${hiddenCount} hidden)` : `${totalSegments} segments`;
        const items: SettingItem[] = [
          { id: "mode", label: "Path display", currentValue: modes[config.mode], values: Object.values(modes), description: "Short: abbreviate. Auto: abbreviate when needed. Full: keep the full path. Native footer: turn off Minimal mode and restore Pi's footer." },
          { id: "minimal", label: "Minimal mode", currentValue: config.minimal ? "On" : "Off", values: switches, description: "Hide the footer and show compact status on the editor borders. Unknown extensions appear below only when active." },
          ...([ ["icon", "Folder icon"], ["branch", "Git status"], ["session", "Session name"] ] as const).map(([id, label]) => ({ id, label, currentValue: config[id] ? "On" : "Off", values: switches })),
          { id: "timeFormat", label: "Time format", currentValue: config.timeFormat, values: ["24h", "12h"], description: "Local time at the right of the path line. 12h includes AM/PM. Not shown in Native footer mode." },
          ...(config.minimal || config.mode !== "native" ? [{ id: "order", label: "Footer order", currentValue: orderSummary, values: ["Open"], description: "Reorder or hide the clock and extension segments supported by this mode." }] : []),
          { id: "add", label: "Add folder alias", currentValue: "Open", values: ["Open"], description: "Name any folder. A blank path uses the current directory. Only the display changes." },
          { id: "manage", label: "Manage folder aliases", currentValue: `${config.aliases.length} aliases`, values: ["Open"], description: "Edit a path or name, or delete an alias." },
        ];
        const menu = new SettingsList(items, 10, getSettingsListTheme(), (id, value) => {
          selected = id;
          if (id === "add" || id === "manage" || id === "order") { done(id); return; }
          save((next) => {
            if (id === "mode") {
              next.mode = (Object.keys(modes) as PathMode[]).find((mode) => modes[mode] === value)!;
              if (next.mode === "native") next.minimal = false;
            } else if (id === "timeFormat") next.timeFormat = value as Config["timeFormat"];
            else next[id as "minimal" | "icon" | "branch" | "session"] = value === "On";
          });
          container.removeChild(list);
          list = buildList();
          container.addChild(list);
          tui.requestRender();
        }, () => done(undefined));
        menu.selectItem(selected);
        return menu;
      };
      let list = buildList();
      container.addChild(new Text(theme.fg("accent", theme.bold("Path bar settings")), 0, 1));
      container.addChild(list);
      return {
        render: (width: number) => container.render(width),
        invalidate: () => container.invalidate(),
        handleInput: (input: string) => { list.handleInput(input); tui.requestRender(); },
      };
    });
    if (!action) return;
    try {
      if (action === "add") { await editAlias(ctx, save); continue; }
      if (action === "order") { await editOrder(ctx, get(), save, statuses()); continue; }
      const aliases = get().aliases;
      if (!aliases.length) { ctx.ui.notify("No folder aliases yet. Add one first.", "info"); continue; }
      const labels = aliases.map((alias) => `${alias.name} → ${alias.path}`);
      const choice = await ctx.ui.select("Select a folder alias", labels);
      if (choice === undefined) continue;
      const alias = aliases[labels.indexOf(choice)];
      if (!alias) continue;
      const operation = await ctx.ui.select(`${alias.name} → ${alias.path}`, ["Edit path or name", "Delete alias"]);
      if (operation === "Edit path or name") await editAlias(ctx, save, alias);
      if (operation === "Delete alias" && await ctx.ui.confirm("Delete folder alias", `Delete "${alias.name}"? The actual folder will not be deleted.`)) {
        if (save((config) => { config.aliases = config.aliases.filter((item) => item.path !== alias.path); })) ctx.ui.notify("Folder alias deleted", "info");
      }
    } catch (error) { ctx.ui.notify(error instanceof Error ? error.message : String(error), "error"); }
  }
}
