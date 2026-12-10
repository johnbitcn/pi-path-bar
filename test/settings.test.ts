import assert from "node:assert/strict";
import test from "node:test";
import { mkdtempSync, mkdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { initTheme } from "@earendil-works/pi-coding-agent";
import { stripTerminalSequences } from "@earendil-works/pi-tui";
import { ConfigStore } from "../src/config.ts";
import { openSettings } from "../src/settings.ts";
initTheme("dark", false);

test("settings menu adds, edits and deletes an arbitrary folder alias", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "pi-path-bar-menu-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const folder = join(dir, "arbitrary"); mkdirSync(folder);
  const store = new ConfigStore(join(dir, "config.json"));
  let config = store.load();
  const snapshots: any[] = [];
  const inputs = [folder, "任意目录", "", "新名称"];
  const selects = ["任意目录 → " + folder, "Edit path or name", "新名称 → " + folder, "Delete alias"];
  const keys = [
    ["\x1b[B", "\x1b[B", "\x1b[B", "\x1b[B", "\x1b[B", "\x1b[B", "\x1b[B", "\r"], // Add
    ["\x1b[B", "\r"], // Manage -> edit
    ["\r"], // Manage -> delete
    ["\x1b"],
  ];
  const errors: string[] = [];
  const ctx: any = { sessionManager: { getCwd: () => dir }, ui: {
    custom: (build: any) => new Promise((done) => {
      const component = build({ requestRender() {} }, { fg: (_color: string, text: string) => text, bold: (text: string) => text }, {}, done);
      assert.ok(component.render(80).join("\n").includes("Path bar settings"));
      for (const key of keys.shift()!) component.handleInput(key);
    }),
    input: async () => inputs.shift(),
    select: async (_title: string, choices: string[]) => {
      const choice = selects.shift(); assert.ok(choices.includes(choice!)); return choice;
    },
    confirm: async () => true,
    notify: (message: string, kind: string) => { if (kind === "error") errors.push(message); },
  } };
  await openSettings(ctx, () => config, (change) => {
    config = store.update(change); snapshots.push(config.aliases); return true;
  });
  assert.deepEqual(errors, []);
  assert.deepEqual(snapshots, [[{ path: folder, name: "任意目录" }], [{ path: folder, name: "新名称" }], []]);
  assert.deepEqual(store.load().aliases, []);
  assert.equal(inputs.length + selects.length + keys.length, 0);
});

for (const input of ["", "   ", undefined]) {
  test(`add alias uses current folder for blank input; Esc cancels (${JSON.stringify(input)})`, async (t) => {
    const dir = mkdtempSync(join(tmpdir(), "pi-path-bar-current-"));
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    const store = new ConfigStore(join(dir, "config.json"));
    let config = store.load();
    let menuCount = 0;
    let inputCount = 0;
    const ctx: any = {
      sessionManager: { getCwd: () => dir },
      ui: {
        custom: (build: any) => new Promise((done) => {
          const component = build({ requestRender() {} }, { fg: (_: string, text: string) => text, bold: (text: string) => text }, {}, done);
          const keys = menuCount++ === 0 ? ["\x1b[B", "\x1b[B", "\x1b[B", "\x1b[B", "\x1b[B", "\x1b[B", "\x1b[B", "\r"] : ["\x1b"];
          for (const key of keys) component.handleInput(key);
        }),
        input: async (_title: string, placeholder: string) => {
          if (inputCount++ === 0) { assert.equal(placeholder, dir); return input; }
          return "当前项目";
        },
        notify: (message: string, kind: string) => { assert.notEqual(kind, "error", message); },
      },
    };
    await openSettings(ctx, () => config, (change) => { config = store.update(change); return true; });
    assert.deepEqual(config.aliases, input === undefined ? [] : [{ path: dir, name: "当前项目" }]);
    assert.equal(inputCount, input === undefined ? 1 : 2);
  });
}

for (const saveFails of [false, true]) {
  test(`time format setting persists both formats and rolls back on save failure (${saveFails})`, async (t) => {
    const dir = mkdtempSync(join(tmpdir(), "pi-path-bar-time-menu-"));
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    const store = new ConfigStore(join(dir, "config.json"));
    let config = store.load();
    let saves = 0;
    const ctx: any = { ui: {
      custom: (build: any) => new Promise((done) => {
        const component = build({ requestRender() {} }, { fg: (_: string, text: string) => text, bold: (text: string) => text }, {}, done);
        const row = () => component.render(100).find((line: string) => line.includes("Time format"));
        assert.ok(row().includes("24h"));
        for (let i = 0; i < 5; i++) component.handleInput("\x1b[B");
        component.handleInput("\r");
        assert.equal(config.timeFormat, saveFails ? "24h" : "12h");
        assert.ok(row().includes(saveFails ? "24h" : "12h"));
        if (!saveFails) {
          assert.equal(store.load().timeFormat, "12h");
          component.handleInput("\r");
          assert.equal(config.timeFormat, "24h");
          assert.equal(store.load().timeFormat, "24h");
        }
        component.handleInput("\x1b");
      }),
    } };
    await openSettings(ctx, () => config, (change) => {
      saves++;
      if (saveFails) return false;
      config = store.update(change);
      return true;
    });
    assert.equal(saves, saveFails ? 1 : 2);
  });
}

test("Footer order shows controllable items and keeps its selection and values on failed saves", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "pi-path-bar-order-menu-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const store = new ConfigStore(join(dir, "config.json"));
  let config = store.update((next) => {
    next.segments = ["offline", "net", "ssh", "clock"];
    next.hiddenSegments = ["ssh", "offline"];
  });
  const statuses = new Map([["path-bar:net", "NET"], ["ssh", "SSH: prod:/app"]]);
  let menu = 0;
  let orderSaves = 0;
  const ctx: any = { ui: {
    custom: (build: any) => new Promise((done) => {
      const component = build({ requestRender() {} }, { fg: (_: string, text: string) => text, bold: (text: string) => text }, {}, done);
      const screen = () => stripTerminalSequences(component.render(100).join("\n"));
      if (menu++ === 0) {
        assert.match(screen(), /3 segments \(1 hidden\)/);
        component.handleInput("\x1b[B");
        component.handleInput("\r"); // Minimal mode Off.
        assert.match(screen(), /Footer order +2 segments\s*\n/);
        for (let i = 0; i < 5; i++) component.handleInput("\x1b[B");
        component.handleInput("\r");
      } else if (menu === 2) {
        const before = screen();
        assert.match(before, /NET/);
        assert.match(before, /▸ ● clock/);
        assert.doesNotMatch(before, /ssh|offline/);
        component.handleInput("<");
        assert.equal(screen(), before);
        component.handleInput(" ");
        assert.equal(screen(), before);
        assert.deepEqual(store.load().segments, ["offline", "net", "ssh", "clock"]);
        assert.deepEqual(store.load().hiddenSegments, ["ssh", "offline"]);
        component.handleInput("<");
        assert.match(screen(), /▸ ● clock[^\n]*\n[^\n]*NET/);
        component.handleInput(" ");
        assert.match(screen(), /▸ ○ clock[^\n]*\(hidden\)/);
        component.handleInput("\x1b");
      } else {
        assert.match(screen(), /2 segments \(1 hidden\)/);
        component.handleInput("\x1b");
      }
    }),
  } };
  await openSettings(ctx, () => config, (change, reinstall) => {
    if (reinstall === false && ++orderSaves <= 2) return false;
    config = store.update(change);
    return true;
  }, () => statuses);
  assert.equal(orderSaves, 4);
  assert.equal(menu, 3);
  assert.deepEqual(store.load().segments, ["offline", "clock", "ssh", "net"]);
  assert.deepEqual(store.load().hiddenSegments, ["ssh", "offline", "clock"]);
});
