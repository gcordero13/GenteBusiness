import "@testing-library/jest-dom/vitest";
import { configure } from "@testing-library/react";
import { config } from "dotenv";

config({ path: ".env.local" });

// The full suite runs ~130 files in parallel; under that load a re-render
// after a mocked action can take longer than Testing Library's default 1 s,
// which made findBy/waitFor tests fail now and then. 5 s keeps them stable.
configure({ asyncUtilTimeout: 5000 });
