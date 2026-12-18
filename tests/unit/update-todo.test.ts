/**
 * update_todo tool: the plugin's only tool. It edits the calling session's
 * project TODO through TodoManager.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createUpdateTodoTool } from "../../src/tools/update-todo.js";
import { TodoManager } from "../../src/core/todo/todo-manager.js";
import { OUTPUT_LABEL } from "../../src/shared/index.js";

type Execute = (args: Record<string, unknown>, context: { directory: string; sessionID?: string }) => Promise<string>;

describe("update_todo", () => {
    let directory: string;
    let execute: Execute;

    beforeEach(() => {
        directory = mkdtempSync(join(tmpdir(), "update-todo-"));
        execute = (createUpdateTodoTool() as unknown as { execute: Execute }).execute;
    });

    afterEach(() => {
        vi.restoreAllMocks();
        rmSync(directory, { recursive: true, force: true });
    });

    function writeTodo(content: string): string {
        const todoPath = join(directory, ".opencode", "todo.md");
        mkdirSync(join(directory, ".opencode"), { recursive: true });
        writeFileSync(todoPath, content);
        return todoPath;
    }

    it("requires status for update action", async () => {
        const result = await execute({ action: "update", task: "Build feature" }, { directory });
        expect(result).toContain(OUTPUT_LABEL.ERROR);
        expect(result).toContain("'status' is required");
    });

    it("requires subtask for add action", async () => {
        const result = await execute({ action: "add", task: "Parent" }, { directory });
        expect(result).toContain(OUTPUT_LABEL.ERROR);
        expect(result).toContain("'subtask' is required");
    });

    it("updates the status of an existing task in the calling session's directory", async () => {
        const todoPath = writeTodo("- [ ] Build feature");

        const result = await execute({ action: "update", task: "Build feature", status: "completed" }, { directory });

        expect(result).toBe(`${OUTPUT_LABEL.DONE} Updated task status: "Build feature" -> completed`);
        expect(readFileSync(todoPath, "utf8")).toBe("- [x] Build feature");
    });

    it("reports an error when the task to update is not found", async () => {
        const todoPath = writeTodo("- [ ] Build feature");

        const result = await execute({ action: "update", task: "Nonexistent", status: "completed" }, { directory });

        expect(result).toBe(`${OUTPUT_LABEL.ERROR} Task not found: "Nonexistent"`);
        expect(readFileSync(todoPath, "utf8")).toBe("- [ ] Build feature");
    });

    it("adds a sub-task under the parent task", async () => {
        const todoPath = writeTodo("- [ ] Parent");

        const result = await execute({ action: "add", task: "Parent", subtask: "Child subtask" }, { directory });

        expect(result).toBe(`${OUTPUT_LABEL.DONE} Added sub-task: "Child subtask" under "Parent"`);
        expect(readFileSync(todoPath, "utf8")).toBe("- [ ] Parent\n  - [ ] Child subtask");
    });

    it("reports an error when the parent task is not found for add", async () => {
        writeTodo("- [ ] Parent");

        const result = await execute({ action: "add", task: "Missing", subtask: "Child subtask" }, { directory });

        expect(result).toBe(`${OUTPUT_LABEL.ERROR} Parent task not found: "Missing"`);
    });

    it("uses the manager of the directory passed by the host", async () => {
        const spy = vi.spyOn(TodoManager.getInstance(directory), "updateItem").mockResolvedValue(true);

        await execute({ action: "update", task: "Task", status: "pending" }, { directory });

        expect(spy).toHaveBeenCalledWith("Task", "pending");
    });

    it("isolates todos per session inside one project directory", async () => {
        const sharedTodo = writeTodo("- [ ] Shared task");
        const sessionsDir = join(directory, ".opencode", "todo-sessions");
        mkdirSync(sessionsDir, { recursive: true });
        const todoA = join(sessionsDir, "ses_a.md");
        const todoB = join(sessionsDir, "ses_b.md");
        writeFileSync(todoA, "- [ ] Task A");
        writeFileSync(todoB, "- [ ] Task B");

        await execute({ action: "update", task: "Task A", status: "completed" }, { directory, sessionID: "ses_a" });
        await execute({ action: "add", task: "Task B", subtask: "Sub B" }, { directory, sessionID: "ses_b" });

        expect(readFileSync(todoA, "utf8")).toBe("- [x] Task A");
        expect(readFileSync(todoB, "utf8")).toBe("- [ ] Task B\n  - [ ] Sub B");
        expect(readFileSync(sharedTodo, "utf8")).toBe("- [ ] Shared task");
    });

    it("sanitizes session IDs before building the session TODO path", async () => {
        const sessionsDir = join(directory, ".opencode", "todo-sessions");
        mkdirSync(sessionsDir, { recursive: true });
        const todoPath = join(sessionsDir, "ses_evil_x.md");
        writeFileSync(todoPath, "- [ ] Safe task");

        await execute({ action: "update", task: "Safe task", status: "progress" }, { directory, sessionID: "ses/evil\\x" });

        expect(readFileSync(todoPath, "utf8")).toBe("- [/] Safe task");
    });
});
