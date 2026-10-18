import { cleanup } from "@testing-library/react";
import { afterEach } from "vitest";

// Component tests opt into jsdom with a `// @vitest-environment jsdom` comment.
afterEach(() => {
  if (typeof document !== "undefined") cleanup();
});
