import { createToolRegistry } from "./tool-engine.js";
import { createTaskTools } from "./task-tools.js";

// Keep all executable capabilities behind one registry and one permission gate.
export function createJarvisToolRegistry(env) {
  return createToolRegistry([
    ...createTaskTools(env),
  ]);
}
