// Deployment diagnostics contain only public DNS destinations, never credentials.
import { createClerkClient } from "@clerk/backend";

if (process.env.VERCEL_ENV === "production" && process.env.CLERK_SECRET_KEY) {
  try {
    const client = createClerkClient({ secretKey: process.env.CLERK_SECRET_KEY });
    const domains = await client.domains.list();
    for (const domain of domains.data) {
      if (domain.name !== "trainkit.dev") continue;
      console.log("TRAINKIT_AUTH_DNS " + JSON.stringify({
        domain: domain.name,
        records: domain.cnameTargets.map(({ host, value, required }) => ({ host, value, required })),
      }));
    }
  } catch {
    console.log("TRAINKIT_AUTH_DNS unavailable; check production Domains in Clerk.");
  }
}
