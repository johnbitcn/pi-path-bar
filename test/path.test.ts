import assert from "node:assert/strict";
import test from "node:test";
import { posix, win32 } from "node:path";
import { stripTerminalSequences, visibleWidth } from "@earendil-works/pi-tui";
import { directoryLine, formatPath, homePath } from "../src/path.ts";

const long = "~/Library/CloudStorage/GoogleDrive-zz.john.cn@gmail.com/我的云端硬盘/Projects/fabric-facet";
test("home conversion respects path boundaries", () => {
  assert.equal(homePath("/Users/john", "/Users/john"), "~");
  assert.equal(homePath("/Users/john/Projects/a", "/Users/john"), "~/Projects/a");
  assert.equal(homePath("/Users/johnny/a", "/Users/john"), "/Users/johnny/a");
  assert.equal(homePath("/tmp/a", "/Users/john"), "/tmp/a");
});
test("paths are shortened even in wide terminals", () => {
  assert.equal(formatPath(long, 200), "\uf07c ~/L/C/G/我/P/fabric-facet");
  assert.equal(formatPath("~", 20), "\uf07c ~");
  assert.equal(formatPath("/", 20), "/");
  assert.equal(formatPath("/tmp/a", 20), "/t/a");
  assert.equal(formatPath("workspace/a", 20), "\uf07c workspace/a");
});
test("shortening preserves the leaf and named root", () => {
  assert.equal(formatPath(long, 35), "\uf07c ~/L/C/G/我/P/fabric-facet");
  assert.equal(formatPath(long, 20), "\uf07c ~/…/fabric-facet");
  assert.equal(formatPath(long, 12), "fabric-facet");
  assert.equal(formatPath("/Library/CloudStorage/project", 20), "/L/C/project");
});
test("all lines fit narrow terminals, including Unicode", () => {
  for (const path of [long, "/", "~", "项目/很长很长的目录/最后目录", "~/👨‍👩‍👧‍👦family/ábc/项目", "~/a/" + "x".repeat(200)]) {
    for (let width = 0; width < 150; width++) {
      assert.ok(visibleWidth(formatPath(path, width)) <= width);
      assert.ok(visibleWidth(directoryLine(path, " (long-feature-branch) • session", width)) <= width);
    }
  }
});
test("Windows paths keep their drive or share root, then prioritize the leaf when short", () => {
  const leaf = "功能-subdir";
  for (const root of ["D:\\", "\\\\server\\share\\", "D:/"]) {
    const separator = root.at(-1)!;
    const full = root + ["Workspaces", "LargeProject", leaf].join(separator);
    const short = root + ["W", "L", leaf].join(separator);
    assert.equal(formatPath(full, 80, { mode: "short" }, win32), short);
    assert.equal(formatPath(full, 80, { mode: "auto" }, win32), full);
    assert.equal(formatPath(full, visibleWidth(short), { mode: "auto" }, win32), short);
    assert.equal(formatPath(full, visibleWidth(leaf), { mode: "short" }, win32), leaf);
    assert.equal(stripTerminalSequences(formatPath(full, visibleWidth(root) + 2, { mode: "full" }, win32)), root + "W…");
    for (const mode of ["short", "auto", "full"] as const) {
      for (let width = 0; width <= 80; width++) assert.ok(visibleWidth(formatPath(full, width, { mode }, win32)) <= width);
    }
  }
  assert.equal(formatPath("D:\\project", 7, { mode: "short" }, win32), "project");
  assert.equal(formatPath("\\\\server\\share", 80, {}, win32), "\\\\server\\share");
});

test("path shortening preserves POSIX backslashes and Windows directory aliases", () => {
  const leaf = "功能\\目录";
  assert.equal(formatPath("/Workspaces/" + leaf, visibleWidth(leaf), {}, posix), leaf);
  assert.equal(formatPath("项目/Workspaces/目录", 80, { aliasName: "项目" }, win32), "\uf07c 项目/W/目录");
  assert.equal(formatPath("C:/Workspaces/目录", 80, { aliasName: "C:" }, win32), "\uf07c C:/W/目录");
});

test("path and suffix cannot inject terminal controls", () => {
  assert.ok(!directoryLine("~/a\nb\x1b[2J", " (x\ny)", 80).match(/[\x00-\x1f\x7f-\x9f]/));
});
test("branch and session get space on a long path", () => {
  const line = directoryLine(long, " (feature) • session", 60);
  assert.ok(line.includes("fabric-facet"));
  assert.ok(line.endsWith(" (feature) • session"));
});
