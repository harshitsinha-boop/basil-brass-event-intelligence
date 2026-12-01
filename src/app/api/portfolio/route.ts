import { ok, route } from "@/lib/api";
import { portfolio } from "@/lib/services/event-service";

export const dynamic = "force-dynamic";
export const GET = route(async () => ok(await portfolio()));
