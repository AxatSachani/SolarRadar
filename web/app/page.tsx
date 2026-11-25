import { Dashboard } from "@/components/Dashboard";
import { getKp, getNow } from "@/lib/api";

// Rendered on the server with real data (fast first paint on slow mobile
// connections, and crawlable), then kept live by the client.
export const revalidate = 30;

export default async function Home() {
  const [now, kp] = await Promise.all([getNow(), getKp()]);
  return <Dashboard initialNow={now.ok ? now.data : null} initialKp={kp.ok ? kp.data : null} loadError={now.ok ? null : now.error} />;
}
