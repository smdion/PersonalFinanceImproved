import { fetchRequestHandler } from "@trpc/server/adapters/fetch";
import { appRouter } from "@/server/routers";
import { createContext } from "@/server/trpc";
import { withRequestWork } from "@/lib/perf/call-work";

const handler = (req: Request) =>
  withRequestWork(req, () =>
    fetchRequestHandler({
      endpoint: "/api/trpc",
      req,
      router: appRouter,
      createContext,
    }),
  );

export { handler as GET, handler as POST };
