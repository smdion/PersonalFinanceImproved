/**
 * `createTestCaller` over the whole app router, for a test that really
 * crosses most routers (permission sweeps, the router baseline, backup
 * round trips). A test of one router builds its caller with
 * `createTestCallerFor` in `setup.ts` instead, so it loads only that
 * router's modules.
 */
// setup first: it installs the Next.js mocks before any router loads.
import { bindTestCaller } from "./setup";
import { createCallerFactory } from "@/server/trpc";
import { appRouter } from "@/server/routers";

export const createTestCaller = bindTestCaller(createCallerFactory(appRouter));
